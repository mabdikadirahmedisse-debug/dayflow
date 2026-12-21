// Local stand-in for GitHub Pages (used by the browser tests): serves DIR under /dayflow/ and
// answers unknown paths with 404.html and HTTP 404, as GitHub Pages does. Usage: node tests/serve-pages.cjs DIR [PORT]
// Mimics GitHub Pages: static files under /dayflow/, 404.html (status 404) for unknown paths.
const http=require('http'),fs=require('fs'),path=require('path');
const root=process.argv[2],base="/dayflow/",port=+(process.argv[3]||4199);
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
http.createServer((q,r)=>{
  let u=decodeURIComponent(q.url.split('?')[0]);
  if(u==='/dayflow'){r.writeHead(301,{Location:base});return r.end()}
  if(!u.startsWith(base)){r.writeHead(404);return r.end('not found')}
  let f=path.join(root,u.slice(base.length)); if(u.endsWith('/')) f=path.join(f,'index.html');
  if(fs.existsSync(f)&&fs.statSync(f).isFile()){r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});return fs.createReadStream(f).pipe(r)}
  r.writeHead(404,{'Content-Type':'text/html'});fs.createReadStream(path.join(root,'404.html')).pipe(r);
}).listen(port,()=>console.log('up'));
