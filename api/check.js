import {checkPass} from "../lib/common.js";
export default function handler(req,res){
  if(req.method!=="POST")return res.status(405).end();
  if(!checkPass(req,res))return;
  res.status(200).json({ok:true});
}
