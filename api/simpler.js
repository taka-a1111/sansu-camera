import {checkPass,readJson,callClaude,sendError,MODEL_FAST} from "../lib/common.js";
// 「もっとかんたんに説明して」（Haiku 5.5）
export default async function handler(req,res){
  if(req.method!=="POST")return res.status(405).end();
  if(!checkPass(req,res))return;
  const {question,answer,grade,subject}=readJson(req);
  const q=String(question||"").slice(0,1500),a=String(answer||"").slice(0,200);
  if(!q)return res.status(400).json({error:"question"});
  const g=Math.max(0,Math.min(6,Math.round(Number(grade)||0)));
  const who=g?`小学${g}年生`:"小学生";
  try{
    const r=await callClaude(req,{model:MODEL_FAST,maxTokens:800,
      text:subject==="ja"
        ?`${who}の子どもに、次の国語の問題の答えの見つけ方を、もっとかんたんに説明してください。本文のどこを見ればよいか、どう考えればよいかを、やさしい言葉で5行以内で。説明の文だけを返す。\n問題：${q}\n答え：${a}`
        :`${who}の子どもに、次の算数の問題の解き方を、もっとかんたんに説明してください。身近なもの（おかし、おはじき、お金など）にたとえて、5行以内で。方程式は使わない。説明の文だけを返す。\n問題：${q}\n答え：${a}`});
    res.status(200).json({text:r.text.trim(),cost:r.cost});
  }catch(e){sendError(res,e)}
}
