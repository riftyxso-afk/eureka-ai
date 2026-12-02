const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(fetcher) {
  const module = {exports:{}};
  const code = ts.transpileModule(fs.readFileSync('lib/image-gen.ts','utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code,{module,exports:module.exports,require:()=>({OPENAGENTIC_API_KEY:'test',OPENAGENTIC_BASE_URL:'https://test.invalid'}),process:{env:{CIORA_API_KEY:'test'}},fetch:fetcher,AbortSignal,Buffer,console:{warn(){}}});
  return module.exports;
}
test('CIORA HTTP and network failures allow the next image provider',async()=>{
  for (const fetcher of [async()=>new Response('',{status:429}),async()=>{throw Error('network')}]) {
    const api=load(fetcher);
    assert.equal(await api.generateImageViaCiora('a book'),null);
  }
});
test('caller cancellation propagates instead of starting a fallback',async()=>{
  const controller=new AbortController();controller.abort();
  const api=load(async()=>{throw controller.signal.reason});
  await assert.rejects(api.generateImageViaCiora('a book',controller.signal));
});
test('oversized remote images are rejected before buffering',async()=>{
  let downloads=0;
  const api=load(async url=>{
    if(url.endsWith('/images/generations'))return Response.json({data:[{url:'https://test.invalid/image.png'}]});
    downloads++;
    return new Response('x',{headers:{'content-type':'image/png','content-length':String(20*1024*1024)}});
  });
  assert.equal(await api.generateImageViaCiora('a book'),null);
  assert.equal(downloads,1);
});
