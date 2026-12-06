import Capacitor
import Security
import UIKit

@objc(LimitlessDevicePlugin)
final class LimitlessDevicePlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    let identifier = "LimitlessDevicePlugin"
    let jsName = "LimitlessDevice"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "configure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readConfig", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readSession", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveSession", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearSession", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "beginFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "appendFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "discardFile", returnType: CAPPluginReturnPromise)
    ]

    private struct Config: Codable {
        let apiId: Int
        let apiHash: String
    }

    private struct Transfer {
        let file: URL
        let size: Int64
        var written: Int64 = 0
    }

    private let files = FileManager.default
    private var exportDirectory: URL {
        files.temporaryDirectory.appendingPathComponent("limitless-exports", isDirectory: true)
    }
    // Capacitor invokes plugin methods on its serial bridge queue.
    private var transfers: [String: Transfer] = [:]
    private var storageReady = false
    // Document picker presentation and callbacks use the main queue.
    private var saveCall: CAPPluginCall?

    override func load() {
        try? files.removeItem(at: exportDirectory)
    }

    private func query(_ name: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "\(Bundle.main.bundleIdentifier ?? "Limitless").telegram",
            kSecAttrAccount as String: name
        ]
    }

    private func requireSuccess(_ status: OSStatus, missingOK: Bool = false) throws {
        if status == errSecSuccess || (missingOK && status == errSecItemNotFound) { return }
        throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
    }

    private func prepareStorage() throws {
        if storageReady { return }
        let support = try files.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        var directory = support.appendingPathComponent("LimitlessDevice", isDirectory: true)
        try files.createDirectory(at: directory, withIntermediateDirectories: true)
        var resources = URLResourceValues()
        resources.isExcludedFromBackup = true
        try directory.setResourceValues(resources)
        let marker = directory.appendingPathComponent("installed")
        if !files.fileExists(atPath: marker.path) {
            // Keychain entries can survive uninstall. A new installation starts with fresh credentials.
            try requireSuccess(SecItemDelete(query("config") as CFDictionary), missingOK: true)
            try requireSuccess(SecItemDelete(query("session") as CFDictionary), missingOK: true)
            try Data().write(to: marker, options: .atomic)
        }
        storageReady = true
    }

    private func read(_ name: String) throws -> Data? {
        var request = query(name)
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &result)
        try requireSuccess(status, missingOK: true)
        return result as? Data
    }

    private func write(_ name: String, _ data: Data) throws {
        let key = query(name)
        let value = [kSecValueData as String: data]
        let updated = SecItemUpdate(key as CFDictionary, value as CFDictionary)
        if updated == errSecItemNotFound {
            var item = key
            item[kSecValueData as String] = data
            item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            try requireSuccess(SecItemAdd(item as CFDictionary, nil))
        } else {
            try requireSuccess(updated)
        }
    }

    private func useKeychain(_ call: CAPPluginCall, action: () throws -> [String: Any]) {
        do {
            try prepareStorage()
            call.resolve(try action())
        } catch {
            call.reject("iOS could not access the saved Telegram setup or sign-in.")
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        useKeychain(call) { ["configured": try read("config") != nil, "savedSession": try read("session") != nil] }
    }

    @objc func configure(_ call: CAPPluginCall) {
        guard let apiId = call.getInt("apiId"), (1...Int(Int32.max)).contains(apiId),
              let hash = call.getString("apiHash"), hash.range(of: "^[a-fA-F0-9]{32}$", options: .regularExpression) != nil else {
            call.reject("Invalid Limitless setup file.")
            return
        }
        useKeychain(call) {
            try write("config", JSONEncoder().encode(Config(apiId: apiId, apiHash: hash)))
            return [:]
        }
    }

    @objc func readConfig(_ call: CAPPluginCall) {
        useKeychain(call) {
            guard let data = try read("config") else { throw NSError(domain: "LimitlessSetup", code: 1) }
            let config = try JSONDecoder().decode(Config.self, from: data)
            return ["apiId": config.apiId, "apiHash": config.apiHash]
        }
    }

    @objc func readSession(_ call: CAPPluginCall) {
        useKeychain(call) {
            guard let data = try read("session"), let session = String(data: data, encoding: .utf8) else { return [:] }
            return ["session": session]
        }
    }

    @objc func saveSession(_ call: CAPPluginCall) {
        guard let session = call.getString("session"), !session.isEmpty else {
            call.reject("No Telegram sign-in to save.")
            return
        }
        useKeychain(call) {
            try write("session", Data(session.utf8))
            return [:]
        }
    }

    @objc func clearSession(_ call: CAPPluginCall) {
        useKeychain(call) {
            try requireSuccess(SecItemDelete(query("session") as CFDictionary), missingOK: true)
            return [:]
        }
    }

    @objc func beginFile(_ call: CAPPluginCall) {
        guard let size = Int64(call.getString("size") ?? ""), size >= 0 else {
            call.reject("Invalid file size.")
            return
        }
        let disallowed = CharacterSet.controlCharacters.union(CharacterSet(charactersIn: "/\\:"))
        let sanitized = (call.getString("name") ?? "").components(separatedBy: disallowed).joined(separator: "_")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let name = ["", ".", ".."].contains(sanitized) ? "limitless-file" : sanitized
        let key = UUID().uuidString
        let directory = exportDirectory.appendingPathComponent(key, isDirectory: true)
        let file = directory.appendingPathComponent(name, isDirectory: false)
        do {
            try files.createDirectory(at: directory, withIntermediateDirectories: true)
            try Data().write(to: file, options: .completeFileProtection)
            transfers[key] = Transfer(file: file, size: size)
            call.resolve(["key": key])
        } catch {
            try? files.removeItem(at: directory)
            call.reject("iOS could not prepare the file. Check available storage.")
        }
    }

    @objc func appendFile(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), var transfer = transfers[key],
              let encoded = call.getString("data"), encoded.utf8.count <= 349528,
              let data = Data(base64Encoded: encoded), data.count <= 256 * 1024,
              Int64(data.count) <= transfer.size - transfer.written else {
            call.reject("Invalid file chunk.")
            return
        }
        do {
            let handle = try FileHandle(forWritingTo: transfer.file)
            defer { try? handle.close() }
            try handle.seek(toOffset: UInt64(transfer.written))
            try handle.write(contentsOf: data)
            transfer.written += Int64(data.count)
            transfers[key] = transfer
            call.resolve()
        } catch {
            call.reject("iOS could not write the file. Check available storage.")
        }
    }

    private func withExport(_ call: CAPPluginCall, present: @escaping (URL, UIViewController) -> Void) {
        guard let key = call.getString("key"), let transfer = transfers[key], transfer.written == transfer.size else {
            call.reject("The file is incomplete.")
            return
        }
        DispatchQueue.main.async {
            guard let controller = self.bridge?.viewController, controller.presentedViewController == nil else {
                call.reject("Close the current dialog and try again.")
                return
            }
            present(transfer.file, controller)
        }
    }

    @objc func saveFile(_ call: CAPPluginCall) {
        withExport(call) { url, controller in
            let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
            picker.delegate = self
            self.saveCall = call
            controller.present(picker, animated: true)
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        saveCall?.resolve(["saved": !urls.isEmpty, "location": "Files"])
        saveCall = nil
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        saveCall?.resolve(["saved": false, "location": ""])
        saveCall = nil
    }

    @objc func shareFile(_ call: CAPPluginCall) {
        withExport(call) { url, controller in
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = controller.view
            sheet.popoverPresentationController?.sourceRect = CGRect(
                x: controller.view.bounds.midX, y: controller.view.bounds.midY, width: 1, height: 1
            )
            sheet.completionWithItemsHandler = { _, shared, _, error in
                if error != nil { call.reject("iOS could not share the file.") }
                else { call.resolve(["shared": shared]) }
            }
            controller.present(sheet, animated: true)
        }
    }

    @objc func discardFile(_ call: CAPPluginCall) {
        if let key = call.getString("key"), let transfer = transfers.removeValue(forKey: key) {
            try? files.removeItem(at: transfer.file.deletingLastPathComponent())
        }
        call.resolve()
    }
}
