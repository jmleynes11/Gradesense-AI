const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),backend=path.join(root,'backend');
const schemas=[];
for(const file of fs.readdirSync(path.join(backend,'models')).filter(x=>x.endsWith('.js'))){const m=require(path.join(backend,'models',file)),fields=[];m.schema.eachPath((name,type)=>fields.push({name,type:type.instance,required:Boolean(type.options.required),ref:type.options.ref}));schemas.push({model:m.modelName,fields,indexes:m.schema.indexes()});}
const source=fs.readFileSync(path.join(backend,'server.js'),'utf8'),routes=[];
for(const [,mount,module] of source.matchAll(/app\.use\("([^"]+)", require\("\.\/routes\/([^"]+)"\)\)/g)){
 const router=require(path.join(backend,'routes',module));for(const layer of router.stack){if(layer.route)for(const method of Object.keys(layer.route.methods))routes.push({method:method.toUpperCase(),path:mount+(layer.route.path==='/'?'':layer.route.path)});}
}
fs.writeFileSync(path.join(__dirname,'api-model-inventory.json'),JSON.stringify({schemas,routes,retiredRouter:'classRoutes.js exists but is not mounted by server.js'},null,2));console.log(JSON.stringify({models:schemas.length,activeRoutes:routes.length}));
