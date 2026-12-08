(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.TeacherPassword=factory();
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  class PasswordChangeError extends Error {
    constructor(code,field){super(code);this.code=code;this.field=field||''}
  }
  function validate(currentPassword,newPassword,confirmation){
    if(typeof currentPassword!=='string'||!currentPassword)throw new PasswordChangeError('current_required','currentPassword');
    if(typeof newPassword!=='string'||!newPassword)throw new PasswordChangeError('new_required','newPassword');
    if(typeof confirmation!=='string'||!confirmation)throw new PasswordChangeError('confirmation_required','confirmPassword');
    if(newPassword!==confirmation)throw new PasswordChangeError('password_mismatch','confirmPassword');
    if(newPassword.length<8)throw new PasswordChangeError('password_too_short','newPassword');
    if(newPassword===currentPassword)throw new PasswordChangeError('same_password','newPassword');
  }
  async function change(options){
    const {currentPassword,newPassword,confirmation,email,userId,createVerifier,isCurrent}=options;
    validate(currentPassword,newPassword,confirmation);
    if(!email||!userId||typeof isCurrent!=='function'||!isCurrent())throw new PasswordChangeError('session_changed');
    // This client must be memory-only and separate from the portal session.
    const verifier=createVerifier();
    try{
      const verified=await verifier.auth.signInWithPassword({email,password:currentPassword});
      if(verified.error)throw verified.error;
      if(!verified.data?.session||verified.data.session.user?.id!==userId||verified.data.user?.id!==userId)throw new PasswordChangeError('session_changed');
      if(!isCurrent())throw new PasswordChangeError('session_changed');
      // Update the newly verified identity, never a mutable session in another tab.
      // Include current_password for projects that enforce it at the Auth API.
      const result=await verifier.auth.updateUser({password:newPassword,current_password:currentPassword});
      if(result.error)throw result.error;
      if(result.data?.user?.id!==userId)throw new PasswordChangeError('password_update_unconfirmed');
      return {changed:true};
    }finally{
      // Local scope revokes only this temporary verification session.
      try{await verifier.auth.signOut({scope:'local'})}catch(error){}
      try{await verifier.auth.stopAutoRefresh?.()}catch(error){}
    }
  }
  return {validate,change};
});
