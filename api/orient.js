import {checkPass,readJson,validImage,callClaude,sendError,MODEL_FAST,MODEL_SOLVE} from "../lib/common.js";
// 写真の向きを判定する（軽くて速い Haiku 5.5）
export default async function handler(req,res){
  if(req.method!=="POST")return res.status(405).end();
  if(!checkPass(req,res))return;
  const {image,strong}=readJson(req);
  if(!validImage(image))return res.status(400).json({error:"image"});
  try{
    const r=await callClaude(req,{model:strong?MODEL_SOLVE:MODEL_FAST,maxTokens:400,image,
      text:"この写真の文字を正しい向きで読めるようにするには、写真を時計回りに何度回せばよいですか。すでに正しい向きなら0。0、90、180、270のどれか1つの数字だけを答えてください。"});
    const m=r.text.match(/\b(0|90|180|270)\b/);
    console.log("orient",strong?"strong":"fast",JSON.stringify(r.text.trim().slice(0,40)),r.stop);
    res.status(200).json({deg:m?Number(m[1]):0,cost:r.cost});
  }catch(e){sendError(res,e)}
}
