import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'

export function preview(port = 4173) {
  const base='/sensor-fusion/'
  const types={'.html':'text/html','.svg':'image/svg+xml','.css':'text/css','.js':'text/javascript','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg','.pdf':'application/pdf'}
  return createServer(async (req,res)=>{
    try {
      let path=decodeURIComponent(new URL(req.url,'http://localhost').pathname)
      if (path==='/' || path===base.slice(0,-1)) return res.writeHead(302,{Location:base}).end()
      if (!path.startsWith(base)) throw Error()
      if (path.endsWith('/')) path+='index.html'
      const file=resolve('dist',path.slice(base.length))
      if(!file.startsWith(resolve('dist')+sep)) throw Error()
      const data=await readFile(file)
      res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}).end(data)
    } catch {
      res.writeHead(404).end('Page unavailable')
    }
  }).listen(port,'127.0.0.1')
}
if (import.meta.main) {
  preview()
  console.log("Preview at http://127.0.0.1:4173/sensor-fusion/")
}
