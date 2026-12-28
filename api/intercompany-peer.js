import {handlePeer} from '../server/intercompany/oidc.mjs';
import {createEnlightenService} from '../server/intercompany-adapter.js';
export default (req,res)=>handlePeer(req,res,'Enlighten',c=>createEnlightenService(c,null));
