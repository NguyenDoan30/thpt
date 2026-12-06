const {test} = require('node:test');
const assert = require('node:assert/strict');
const passwords = require('../student-site/student-password.js');

// Deliberately fake Auth responses; no network or real credentials are used.
function fixture(overrides = {}) {
  const calls = [];
  const verifier = {auth:{
    async signInWithPassword(input) {
      calls.push({type:'verify',input});
      return {data:{user:{id:'student-a'},session:{user:{id:'student-a'}}},error:null};
    },
    async updateUser(input) {
      calls.push({type:'update',input});
      return {data:{user:{id:'student-a'}},error:null};
    },
    async signOut(input) { calls.push({type:'signOut',input}); return {error:null}; },
    async stopAutoRefresh() { calls.push({type:'stopRefresh'}); }
  }};
  Object.assign(verifier.auth, overrides);
  const options = {
    currentPassword:'old-test-password',newPassword:'new-test-password',confirmation:'new-test-password',
    email:'student@example.invalid',userId:'student-a',isCurrent:()=>true,
    createVerifier:()=>{calls.push({type:'create'});return verifier;}
  };
  return {calls,options};
}

for (const [name,changes,code] of [
  ['requires the old password',{currentPassword:''},'current_required'],
  ['requires a new password',{newPassword:''},'new_required'],
  ['requires the repeated new password',{confirmation:''},'confirmation_required'],
  ['rejects nonmatching new passwords',{confirmation:'different-password'},'password_mismatch'],
  ['requires at least eight characters',{newPassword:'short',confirmation:'short'},'password_too_short'],
  ['rejects reuse of the old password',{newPassword:'old-test-password',confirmation:'old-test-password'},'same_password'],
  ['requires a signed-in identity',{userId:''},'session_changed'],
  ['requires an email',{email:''},'session_changed'],
  ['does not start after sign-out',{isCurrent:()=>false},'session_changed']
]) {
  test(name,async()=>{
    const {calls,options}=fixture();
    await assert.rejects(passwords.change({...options,...changes}),{code});
    assert.equal(calls.length,0,'Invalid input must not reach Auth.');
  });
}

test('verifies the old password before updating the verified user, then revokes only the temporary session',async()=>{
  const {calls,options}=fixture();
  assert.deepEqual(await passwords.change(options),{changed:true});
  assert.deepEqual(calls.map(call=>call.type),['create','verify','update','signOut','stopRefresh']);
  assert.deepEqual(calls[1].input,{email:options.email,password:options.currentPassword});
  assert.deepEqual(calls[2].input,{password:options.newPassword,current_password:options.currentPassword});
  assert.deepEqual(calls[3].input,{scope:'local'});
});

test('does not trim passwords or accept a confirmation that differs only by whitespace',async()=>{
  const {calls,options}=fixture();
  const next='  new-test-password  ';
  await passwords.change({...options,currentPassword:' old-test-password ',newPassword:next,confirmation:next});
  assert.equal(calls.find(call=>call.type==='verify').input.password,' old-test-password ');
  assert.equal(calls.find(call=>call.type==='update').input.password,next);
  const other=fixture();
  await assert.rejects(passwords.change({...other.options,newPassword:next,confirmation:next.trim()}),{code:'password_mismatch'});
  assert.equal(other.calls.length,0);
});

test('never updates when the server rejects the old password',async()=>{
  const {calls,options}=fixture({async signInWithPassword(){return {error:{code:'invalid_credentials'}};}});
  await assert.rejects(passwords.change(options),{code:'invalid_credentials'});
  assert.ok(!calls.some(call=>call.type==='update'));
  assert.deepEqual(calls.find(call=>call.type==='signOut').input,{scope:'local'});
});

test('never updates if verification throws a network error',async()=>{
  const {calls,options}=fixture({async signInWithPassword(){throw new Error('Network unavailable');}});
  await assert.rejects(passwords.change(options),/Network unavailable/);
  assert.ok(!calls.some(call=>call.type==='update'));
  assert.ok(calls.some(call=>call.type==='signOut'));
});

for (const data of [
  {user:{id:'student-b'},session:{user:{id:'student-b'}}},
  {user:{id:'student-a'},session:null},
  {user:{id:'student-a'},session:{user:{id:'student-b'}}}
]) {
  test('rejects a missing or mismatched verified identity: '+JSON.stringify(data),async()=>{
    const {calls,options}=fixture({async signInWithPassword(){return {data,error:null};}});
    await assert.rejects(passwords.change(options),{code:'session_changed'});
    assert.ok(!calls.some(call=>call.type==='update'));
  });
}

test('does not update after the user leaves or changes accounts while verification is pending',async()=>{
  let active=true;
  const {calls,options}=fixture({async signInWithPassword(){
    active=false;
    return {data:{user:{id:'student-a'},session:{user:{id:'student-a'}}},error:null};
  }});
  await assert.rejects(passwords.change({...options,isCurrent:()=>active}),{code:'session_changed'});
  assert.ok(!calls.some(call=>call.type==='update'));
  assert.ok(calls.some(call=>call.type==='signOut'));
});

for (const code of ['weak_password','current_password_mismatch','over_request_rate_limit','reauthentication_needed']) {
  test('propagates Auth rejection without success: '+code,async()=>{
    const {calls,options}=fixture({async updateUser(){return {data:{user:null},error:{code}};}});
    await assert.rejects(passwords.change(options),{code});
    assert.ok(calls.some(call=>call.type==='signOut'));
  });
}

test('requires a confirmed update response for the same student',async()=>{
  const {calls,options}=fixture({async updateUser(){return {data:{user:null},error:null};}});
  await assert.rejects(passwords.change(options),{code:'password_update_unconfirmed'});
  assert.ok(calls.some(call=>call.type==='signOut'));
});

test('cleanup failures do not turn a confirmed change into a false failure',async()=>{
  const {options}=fixture({
    async signOut(){throw new Error('Temporary session already revoked');},
    async stopAutoRefresh(){throw new Error('Already stopped');}
  });
  assert.deepEqual(await passwords.change(options),{changed:true});
});
