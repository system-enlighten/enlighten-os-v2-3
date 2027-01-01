import {timingSafeEqual} from 'node:crypto';
import {operationalAdaptersEnabled,operationalProductionFailures} from '../server/preview-isolation.js';
import {runScheduledAgents} from '../server/agent-schedule.js';

// Called each morning by the Vercel Schedule in vercel.json. Logs only setting names, never values.
export function createAgentRunHandler({env=process.env,run=runScheduledAgents}={}) {
  return async (req,res)=>{
    res.setHeader('Cache-Control','no-store');
    if(env.VERCEL_ENV!=='production')return res.status(404).json({ok:false});
    if(req.method!=='GET')return res.status(405).json({ok:false});
    const secret=env.CRON_SECRET;
    if(!secret){console.error('Agent schedule blocked: CRON_SECRET is not set');return res.status(503).json({ok:false})}
    const expected=Buffer.from('Bearer '+secret),actual=Buffer.from(String(req.headers.authorization||''));
    if(actual.length!==expected.length||!timingSafeEqual(expected,actual))return res.status(401).json({ok:false});
    if(!operationalAdaptersEnabled(env)||env.SUPABASE_DIRECT_OPERATIONAL_WRITES!=='1') {
      const reasons=[...operationalProductionFailures(env),...(env.SUPABASE_DIRECT_OPERATIONAL_WRITES==='1'?[]:['SUPABASE_DIRECT_OPERATIONAL_WRITES:not-enabled'])];
      console.error('Agent schedule blocked: '+reasons.join(', '));
      return res.status(503).json({ok:false});
    }
    try {
      const result=await run({env});
      if(result.skipped)console.log('Agent schedule skipped: '+result.skipped);
      return res.status(result.failed?503:200).json({ok:!result.failed,...result});
    }catch(error){
      console.error('Agent schedule failed',error.code||error.name);
      return res.status(503).json({ok:false});
    }
  };
}
export default createAgentRunHandler();
