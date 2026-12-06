// SharedWorker memory belongs to this origin and browser profile.
let version = 'empty'
let session = null
const ports = new Set()

self.onconnect = ({ ports: [port] }) => {
  ports.add(port)
  const send = target => target.postMessage({ version, session })
  port.onmessage = ({ data }) => {
    if (data.type === 'leave') {
      ports.delete(port)
      port.close()
      if (ports.size === 0) { version = 'empty'; session = null }
      return
    }
    if (data.type !== 'replace' || data.previous !== version) {
      send(port)
      return
    }
    version = data.version
    session = data.session
    for (const peer of ports) if (peer !== port) send(peer)
  }
  send(port)
}
