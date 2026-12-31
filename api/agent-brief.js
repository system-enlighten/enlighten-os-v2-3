import {timingSafeEqual} from 'node:crypto';
import {operationalAdaptersEnabled} from '../server/preview-isolation.js';
import {morningBrief} from '../server/agent-desk.js';

export function createAgentBriefHandler({env=process.env,run=morningBrief}={}) {
  return async (req,res)=>{
    res.setHeader('Cache-Control','no-store');
    if(env.VERCEL_ENV!=='production')return res.status(404).json({ok:false});
    if(req.method!=='GET')return res.status(405).json({ok:false});
    const secret=env.CRON_SECRET;
    if(!secret)return res.status(503).json({ok:false});
    const expected=Buffer.from('Bearer '+secret),actual=Buffer.from(String(req.headers.authorization||''));
    if(actual.length!==expected.length||!timingSafeEqual(expected,actual))return res.status(401).json({ok:false});
    if(!operationalAdaptersEnabled(env)||env.SUPABASE_DIRECT_OPERATIONAL_WRITES!=='1') {
      return res.status(503).json({ok:false});
    }
    try {
      const result=await run();
      return res.status(result.failed?503:200).json({ok:!result.failed,...result});
    }catch(error){
      console.error('Management brief job failed',error.code||error.name);
      return res.status(503).json({ok:false});
    }
  };
}
export default createAgentBriefHandler();
