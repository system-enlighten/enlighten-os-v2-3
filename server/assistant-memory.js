import {failure,text} from './project-write-storage.js';
import {studioMember} from './studio-settings.js';

const table='enlighten_operational.assistant_conversations';
const columns='id::text AS id,message,reply';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const cursor=/^[1-9]\d{0,17}$/;

export function assistantMember(user){
  const id=studioMember(user);
  if(!/^(admin|user)$/i.test(user.appAccess))throw failure('A staff account is required.',403);
  return id;
}

export function conversationRequestId(value){
  if(typeof value!=='string'||!uuid.test(value))throw failure('Invalid message. Retry sending it.');
  return value;
}

export async function readConversation(database,userId,topic,{before=null,limit=30}={}){
  if(before!==null&&(typeof before!=='string'||!cursor.test(before)))throw failure('Invalid history page.');
  const rows=await database.rows(`SELECT ${columns} FROM ${table}
    WHERE user_id=$1 AND topic=$2 AND ($3::bigint IS NULL OR id<$3)
    ORDER BY id DESC LIMIT $4`,[userId,topic,before,limit+1]);
  return {turns:rows.slice(0,limit).reverse(),older:rows.length>limit?rows[limit-1].id:null};
}

export async function recallEarlierTurns(database,userId,topic,message,before){
  const words=[...new Set(message.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[])].slice(0,25);
  if(!words.length||!before)return [];
  return database.rows(`WITH search AS (SELECT websearch_to_tsquery('english',$3) AS query)
    SELECT ${columns} FROM ${table} CROSS JOIN search
    WHERE user_id=$1 AND topic=$2 AND id<$4 AND
      to_tsvector('english', message || ' ' || reply) @@ search.query
    ORDER BY ts_rank(to_tsvector('english', message || ' ' || reply),search.query) DESC,
      ${table}.id DESC LIMIT 5`,[userId,topic,words.join(' OR '),before]);
}

export async function findConversationTurn(database,userId,topic,requestId){
  const [turn]=await database.rows(`SELECT ${columns} FROM ${table} WHERE user_id=$1 AND topic=$2 AND request_id=$3`,
    [userId,topic,requestId]);
  return turn;
}

export async function rememberConversation(database,{userId,topic,requestId,message,reply}){
  const stored=await database.rows(`INSERT INTO ${table}(user_id,topic,request_id,message,reply)
    VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id,topic,request_id) DO NOTHING RETURNING ${columns}`,
    [userId,topic,requestId,text(message).slice(0,4000),text(reply).slice(0,4000)]);
  return stored[0]??await findConversationTurn(database,userId,topic,requestId);
}
