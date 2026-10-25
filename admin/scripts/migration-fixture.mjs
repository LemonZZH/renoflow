import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const receipt='../artifacts/migration/session.local.json';
export async function ensureFixture(base){
 const call=async(path,token='',data,method=data?'POST':'GET')=>{const r=await fetch(base+'/api/v1'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});if(!r.ok)throw new Error(path+': '+r.status);return r.json()};
 try{const f=JSON.parse(await readFile(receipt,'utf8'));await call('/projects/'+f.project.id,f.admin.access_token);return {...f,base}}catch{}
 const admin=await call('/auth/mock-login','',{name:'视觉验收管理员',role:'company_admin'}),customer=await call('/auth/mock-login','',{name:'视觉验收客户（虚构）',role:'customer'}),token=admin.access_token;
 const intake=await call('/intakes',customer.access_token,{customer_name:'林女士（视觉验收示例）',contact:'13800000000',text:'虚构示例：89平米两居室，原木与暖白色。厨房增加收纳，台面改成岩板，材料未确认可能影响工期。阳台预留洗烘柜。',processing_consent:true,marketing_consent:true});
 const run=await call('/intakes/'+intake.id+'/analyze',token,{});
 const facts={...run.result_json,summary:'原木与暖白的两居室改造，优先解决厨房收纳、台面材料与阳台洗烘动线。',lead_profile:{area:'89平米',budget:'20–25万元',style:'原木奶油风'},tasks:[{title:'复核厨房收纳与插座方案',owner_role:'设计师 · 小陈',due_date:'2026-10-25'},{title:'确认岩板台面材料与尺寸',owner_role:'项目经理 · 小周',due_date:'2026-10-28'},{title:'核对阳台洗烘柜上下水',owner_role:'施工负责人',due_date:'2026-10-30'}]};
 await call('/analyses/'+run.id+'/approve',token,{result:facts});const project=await call('/leads/'+intake.lead_id+'/convert-project',token,{name:'栖岸 · 原木之家',address:'视觉验收示例 · 89㎡两居'});const d=await call('/projects/'+project.id,token);
 for(const [index,task] of d.tasks.entries())await call('/tasks/'+task.id,token,{status:['done','doing','todo'][index]},'PATCH');for(const change of d.changes)await call('/change-requests/'+change.id,token,{status:'awaiting_customer'},'PATCH');
 const report=await call('/projects/'+project.id+'/client-updates',token,{});await call('/client-updates/'+report.id,token,{body:'本期已核对厨房收纳方案与插座布局。\n岩板台面材料正在核对，阳台洗烘柜尺寸将在下次现场沟通中确认。\n请留意台面变更申请，费用和工期以双方最终确认为准。',status:'published'},'PATCH');const draft=await call('/projects/'+project.id+'/marketing-drafts',token,{draft_type:'moments'});
 const fixture={base,admin,customer,project,intake,run,draft};await mkdir('../artifacts/migration',{recursive:true});await writeFile(receipt,JSON.stringify(fixture,null,2),{mode:0o600});return fixture;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){await ensureFixture(process.env.E2E_BASE_URL||'http://127.0.0.1:4188');console.log('Fictitious visual fixture ready; private session saved under artifacts/.')}
