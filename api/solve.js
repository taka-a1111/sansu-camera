import {checkPass,readJson,validImage,callClaude,sendError,solvePrompt,kokugoPrompt,autoPrompt,MODEL_SOLVE} from "../lib/common.js";
import {jsonrepair} from "jsonrepair";
// AIが中身を文字列のJSONにして返したり、JSONが少し崩れていたりしても読めるようにする
const loose=t=>{try{return JSON.parse(t)}catch(e){}try{return JSON.parse(jsonrepair(t))}catch(e){return undefined}};
const deep=v=>{if(typeof v==="string"){const t=v.trim();if((t.startsWith("{")&&t.endsWith("}"))||(t.startsWith("[")&&t.endsWith("]"))){const p=loose(t);if(p!==undefined)return deep(p)}return v}if(Array.isArray(v))return v.map(deep);if(v&&typeof v==="object"){const o={};for(const k in v)o[k]=deep(v[k]);return o}return v};
// 問題を読み取り、答え・解き方・図・教え方を返す（Sonnet 5.5）。ツールの入力として受け取るので、必ず正しいJSONになる
const TOOL={name:"submit_explanation",description:"読み取った算数の問題と、その答え・解き方・図・教え方を提出する",
  input_schema:{type:"object",properties:{
    subject:{type:"string",enum:["math","ja"]},readable:{type:"boolean"},reason:{type:"string"},grade_guess:{type:"string"},
    problems:{type:"array",items:{type:"object",properties:{
      question:{type:"string"},answer:{type:"string"},figure:{type:"object"},
      steps:{type:"array",items:{type:"string"}},
      evidence:{type:"array",items:{type:"object",properties:{quote:{type:"string"},where:{type:"string"}}}},points:{type:"array",items:{type:"string"}},teach:{type:"array",items:{type:"string"}},pitfalls:{type:"array",items:{type:"string"}}
    },required:["question","answer","steps"]}}
  },required:["readable","problems"]}};
export default async function handler(req,res){
  if(req.method!=="POST")return res.status(405).end();
  if(!checkPass(req,res))return;
  const body=readJson(req);
  const images=[].concat(body.images||body.image||[]).slice(0,4);
  if(!images.length||!images.every(validImage))return res.status(400).json({error:"image"});
  const subj=body.subject==="ja"?"ja":body.subject==="math"?"math":"auto",ja=subj==="ja",grade=body.grade;
  const g=Math.max(0,Math.min(6,Math.round(Number(grade)||0)));
  try{
    const r=await callClaude(req,{model:MODEL_SOLVE,maxTokens:subj==="math"?8000:10000,image:images,tool:TOOL,
      text:(subj==="auto"?autoPrompt(g):ja?kokugoPrompt(g):solvePrompt(g))+"\n結果は、文章では返さず、必ず submit_explanation ツールを1回だけ呼んで提出する（上の形式のJSONをそのままツールの入力にする）。"});
    let data=r.input&&typeof r.input==="object"?deep(r.input):null;
    if(!data&&r.text){const a=r.text.indexOf("{"),b=r.text.lastIndexOf("}");if(a>=0&&b>a){const p=loose(r.text.slice(a,b+1));if(p&&typeof p==="object")data=deep(p)}}
    if(data&&typeof data.problems==="string")data.problems=loose(data.problems);
    if(data&&!Array.isArray(data.problems)&&data.readable===false)data.problems=[];
    if(!data||!Array.isArray(data.problems)){console.error("solve: bad data",JSON.stringify(data).slice(0,300));console.error("solve: no data",r.stop,(r.text||"").slice(0,300));throw Object.assign(new Error("format"),{status:502,reason:r.stop==="max_tokens"?"long":"format"})}
    try{console.log("figures",JSON.stringify(data.problems.map(p=>p&&p.figure)).slice(0,2000))}catch(e){}
    if(subj!=="auto")data.subject=subj;
    else if(data.subject!=="ja"&&data.subject!=="math")data.subject=(data.problems||[]).some(p=>p&&Array.isArray(p.evidence)&&p.evidence.length)?"ja":"math";
    res.status(200).json({data,cost:r.cost});
  }catch(e){sendError(res,e)}
}
