const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const vm = require('node:vm');
test('PostgreSQL permanent claim survives concurrency and a new connection', { skip: process.env.BUFFER_TEST_DATABASE !== 'true' }, async () => {
  const { PrismaClient } = require('@prisma/client');
  const ts = require('typescript');
  const connections = [];
  class TrackedPrisma extends PrismaClient { constructor() { super(); connections.push(this); } }
  const module = { exports: {} };
  const source = fs.readFileSync('libraries/nestjs-libraries/src/integrations/buffer/buffer.delivery.ts', 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
  vm.runInNewContext(output.outputText, { module, exports: module.exports, require: () => ({ PrismaClient: TrackedPrisma }) });
  const a = new module.exports.BufferDeliveryStore();
  const b = new module.exports.BufferDeliveryStore();
  const verification = new PrismaClient(); const id = 'test-' + randomUUID();
  try {
    const claims = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? a : b).claim(id, 'request')));
    assert.equal(claims.filter(r => r.acquired).length, 1);
    await a.accepted(id, 'accepted-post');
    await Promise.all(connections.map(c => c.$disconnect()));
    assert.equal((await verification.bufferDelivery.findUniqueOrThrow({ where: { id } })).bufferPostId, 'accepted-post');
    assert.equal((await b.claim(id, 'request')).acquired, false);
  } finally {
    await verification.bufferDelivery.deleteMany({ where: { id } });
    await Promise.all([...connections, verification].map(c => c.$disconnect()));
  }
});

test('workspace credentials persist encrypted and stay isolated in PostgreSQL', { skip: process.env.BUFFER_TEST_DATABASE !== 'true' }, async () => {
  const {PrismaClient}=require('@prisma/client');const ts=require('typescript');
  const clients=[];
  class TrackedPrisma extends PrismaClient {constructor(){super();clients.push(this);}}
  const module={exports:{}};
  process.env.JWT_SECRET='isolated-postgres-workspace-secret';
  const code=ts.transpileModule(fs.readFileSync('libraries/nestjs-libraries/src/integrations/buffer/buffer.workspace.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code,{module,exports:module.exports,process,Buffer,require:n=>n==='@prisma/client'?{PrismaClient:TrackedPrisma}:require(n)});
  const p=new PrismaClient();const ids=[randomUUID(),randomUUID()];
  try{
    for(let i=0;i<ids.length;i++){
      await p.organization.create({data:{id:ids[i],name:'Isolated Buffer test'}});
      await p.bufferWorkspace.create({data:{organizationId:ids[i],bufferOrganizationId:'buffer-'+i,encryptedApiKey:module.exports.encryptBufferKey(ids[i],'key-'+i)}});
    }
    assert.equal((await module.exports.readBufferWorkspace(ids[0])).apiKey,'key-0');
    assert.equal((await module.exports.readBufferWorkspace(ids[1])).apiKey,'key-1');
    assert.equal(await module.exports.readBufferWorkspace(randomUUID()),undefined);
    const stored=await p.bufferWorkspace.findUniqueOrThrow({where:{organizationId:ids[0]}});
    assert.notEqual(stored.encryptedApiKey,'key-0');
    assert.throws(()=>module.exports.decryptBufferKey(ids[1],stored.encryptedApiKey));
  }finally{
    await p.organization.deleteMany({where:{id:{in:ids}}});
    await Promise.all([...clients,p].map(c=>c.$disconnect()));
  }
});
