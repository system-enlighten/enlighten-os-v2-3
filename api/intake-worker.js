import {timingSafeEqual} from 'node:crypto';
import {pollDrawingMailbox} from '../server/mailbox-poller.js';
import {isValidationDeployment,validationMailbox,validationMailboxAddress,validationSender} from '../server/isolated-validation.js';
import {isOperationalPreview} from '../server/preview-isolation.js';

export function createIntakeWorker({env=process.env,poll=pollDrawingMailbox}={}) {
  return async (req,res)=>{
    const send=(status,body)=>res.status(status).json(body);
    res.setHeader('Cache-Control','no-store');
    const validation=isValidationDeployment(env);
    if (!validation||!isOperationalPreview(env)) return send(404,{ok:false});
    if (req.method!=='POST') {
      res.setHeader('Allow','POST');
      return send(405,{ok:false});
    }
    const secret=env.ENLIGHTEN_VALIDATION_MAIL_SECRET;
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(secret||'')) return send(503,{ok:false});
    const expected=Buffer.from('Bearer '+secret);
    const actual=Buffer.from(typeof req.headers.authorization==='string'?req.headers.authorization:'');
    if (actual.length!==expected.length||!timingSafeEqual(actual,expected)) return send(401,{ok:false});
    const pageToken=req.body?.pageToken;
    if (pageToken!==undefined&&(typeof pageToken!=='string'||pageToken.length>2048)) return send(400,{ok:false});
    try {
      const origin='https://'+env.VERCEL_URL;
      const options={mailbox:validationMailbox(),env:{...env,EMAIL_INTAKE_POLL_ENABLED:'1',
        EMAIL_INTAKE_PREVIEW_MAILBOX:validationMailboxAddress,EMAIL_INTAKE_ADDRESS:validationMailboxAddress,
        EMAIL_ALLOWED_SENDERS:validationSender,EMAIL_INTAKE_START_MS:'1',EMAIL_INTAKE_APP_URL:origin,
        EMAIL_INTAKE_PREVIEW_ORIGIN:origin}};
      const result=await poll({...options,pageToken:pageToken||undefined});
      return send(result.failed||result.uncertain?503:200,{ok:!(result.failed||result.uncertain),...result});
    } catch(error) {
      console.error('Drawing intake worker blocked',Number(error.statusCode)||500);
      return send(503,{ok:false});
    }
  };
}

export default createIntakeWorker();
