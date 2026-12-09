import {checkPass,readJson,validImage,callClaude,sendError,solvePrompt,MODEL_SOLVE} from "../lib/common.js";
// 問題を読み取り、答え・解き方・図・教え方をJSONで返す（Sonnet 5.5）
export default async function handler(req,res){
  if(req.method!=="POST")return res.status(405).end();
  if(!checkPass(req,res))return;
  const {image,grade}=readJson(req);
  if(!validImage(image))return res.status(400).json({error:"image"});
  const g=Math.max(0,Math.min(6,Math.round(Number(grade)||0)));
  try{
    const r=await callClaude(req,{model:MODEL_SOLVE,maxTokens:6000,image,text:solvePrompt(g)});
    const a=r.text.indexOf("{"),b=r.text.lastIndexOf("}");
    let data=null;
    if(a>=0&&b>a){try{data=JSON.parse(r.text.slice(a,b+1))}catch(e){data=null}}
    if(!data){console.error("solve: not json",r.text.slice(0,300));throw Object.assign(new Error("format"),{status:502,reason:"format"})}
    try{console.log("figures",JSON.stringify((data.problems||[]).map(p=>p&&p.figure)).slice(0,2000))}catch(e){}
    res.status(200).json({data,cost:r.cost});
  }catch(e){sendError(res,e)}
}
