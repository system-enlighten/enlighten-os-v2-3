export const validationBranch='review/enlighten-validation-20261203';
export const validationMailboxAddress='studio-validation@example.test';
export const validationSender='employee-validation@example.test';
export const existingPreviewDriveAccount='enlighten-os-preview@enlighten-os.iam.gserviceaccount.com';

export function isValidationDeployment(env=process.env) {
  return env.VERCEL_GIT_COMMIT_REF===validationBranch||env.ENLIGHTEN_ISOLATED_VALIDATION==='1';
}

export function validationFixtureFailures(env,url,root) {
  const failures=[];
  if (env.VERCEL_ENV!=='preview'||env.VERCEL_GIT_COMMIT_REF!==validationBranch||
      env.ENLIGHTEN_ISOLATED_VALIDATION!=='1') failures.push('validation-deployment-context');
  const ref=env.SUPABASE_PREVIEW_PROJECT_REF;
  const expectedUser=url.hostname==='db.'+ref+'.supabase.co'?
    'enlighten_release_preview':'enlighten_release_preview.'+ref;
  if (url.pathname!=='/enlighten_release_validation'||decodeURIComponent(url.username)!==expectedUser||
      !url.password||!['','5432'].includes(url.port)||url.search||url.hash||
      (env.SUPABASE_PRODUCTION_PROJECT_REF&&ref===env.SUPABASE_PRODUCTION_PROJECT_REF)) {
    failures.push('validation-database-isolation');
  }
  let serviceAccount;
  try { serviceAccount=JSON.parse(env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON||'null'); } catch {}
  const email=serviceAccount?.client_email||'';
  if (!root||root!==env.ENLIGHTEN_VALIDATION_DRIVE_ROOT_ID||root===env.SUPABASE_PRODUCTION_DRIVE_ROOT_ID||
      !(email===existingPreviewDriveAccount||/^enlighten-validation@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(email))||
      !serviceAccount.private_key) failures.push('validation-drive-isolation');
  return failures;
}

const encode=value=>Buffer.from(value).toString('base64url');
const messageId='enlighten-validation-drawing-1';
const sink=new Set();

export function validationMailbox() {
  return {
    profile:async()=>({emailAddress:validationMailboxAddress}),
    labels:async()=>({labels:[{id:'Label_Validation',name:'ENLIGHTEN_DRAWINGS',type:'user'}]}),
    threads:async()=>({threads:[{id:messageId}]}),
    thread:async()=>({messages:[{
      id:messageId,internalDate:String(Date.now()),payload:{
        mimeType:'multipart/mixed',
        headers:[{name:'From',value:validationSender},{name:'Subject',value:'Validation drawing'}],
        parts:[{mimeType:'text/plain',body:{data:encode('Synthetic drawing test')}},
          {mimeType:'application/octet-stream',filename:'validation.dwg',body:{size:6,data:encode('AC1014')}}]
      }
    }]}),
    message:async id=>{
      if (id!==messageId) throw new Error('Unknown validation message');
      return (await validationMailbox().thread()).messages[0];
    },
    sent:async id=>({messages:sink.has(id)?[{id}]:[]}),
    send:async raw=>{
      const mime=Buffer.from(raw,'base64url').toString('utf8');
      const headers=mime.split('\r\n\r\n',1)[0];
      const id=/^Message-ID: <([^>]+)>\r?$/im.exec(headers)?.[1];
      if (id) sink.add(id);
      return {id:id||'validation-mail-sink'};
    }
  };
}
