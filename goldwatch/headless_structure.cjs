'use strict';
// Execute the very same pure structure functions used by the chart, without a DOM.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const code=['structure','structure_layers','ict','ict_ai'].map(name=>
 fs.readFileSync(path.join(__dirname,'static',name+'.js'),'utf8')).join('\n');
const input=JSON.parse(fs.readFileSync(0,'utf8'));
const facts=vm.runInNewContext(code+'\nictFacts(rows,seconds)',input,{timeout:4500});
process.stdout.write(JSON.stringify(facts));
