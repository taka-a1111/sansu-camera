import crypto from "node:crypto";

// 料金（USD / 100万トークン）。2026-12-09 時点の公式価格
const PRICE={"claude-sonnet-5-5":{in:2,out:10},"claude-haiku-5-5":{in:0.10,out:0.50}};
const YEN_PER_USD=150;
export const BUILD="2026-12-10b";
export const MODEL_SOLVE="claude-sonnet-5-5";
export const MODEL_FAST="claude-haiku-5-5";

export function costYen(model,usage){
  const p=PRICE[model];if(!p||!usage)return 0;
  const usd=(usage.input_tokens||0)/1e6*p.in+(usage.output_tokens||0)/1e6*p.out;
  return Math.round(usd*YEN_PER_USD*100)/100;
}

// 合言葉の確認。APP_PASSCODE が未設定なら誰も使えない（設定し忘れで公開されないように）
export function checkPass(req,res){
  res.setHeader("x-build",BUILD);
  const want=process.env.APP_PASSCODE||"";
  const got=String(req.headers["x-app-pass"]||"");
  const h=v=>crypto.createHash("sha256").update(v).digest();
  if(!want||!crypto.timingSafeEqual(h(want),h(got))){res.status(401).json({error:"pass"});return false}
  return true;
}

export function readJson(req){
  if(req.body&&typeof req.body==="object")return req.body;
  try{return JSON.parse(req.body||"{}")}catch(e){return{}}
}

export function validImage(b64){
  return typeof b64==="string"&&b64.length>100&&b64.length<6_000_000&&/^[A-Za-z0-9+/=]+$/.test(b64.slice(0,200));
}

// Claude API を呼ぶ。利用者が画面を閉じたら呼び出しも止める
export async function callClaude(req,{model,maxTokens,text,image,tool}){
  const key=process.env.ANTHROPIC_API_KEY;
  if(!key){console.error("ANTHROPIC_API_KEY is not set");throw Object.assign(new Error("no key"),{status:500,reason:"nokey"})}
  const ctl=new AbortController();
  const onClose=()=>{if(!req.complete||req.aborted)ctl.abort()};
  req.on("close",onClose);
  const content=[];
  for(const im of [].concat(image||[]))content.push({type:"image",source:{type:"base64",media_type:"image/jpeg",data:im}});
  content.push({type:"text",text});
  try{
    const r=await fetch("https://api.anthropic.com/v1/messages",{
      method:"POST",signal:ctl.signal,
      headers:{"x-api-key":key,"anthropic-version":"2023-06-01","content-type":"application/json"},
      // tool を渡すと、答えをツールの入力（正しいJSON）として受け取る。このモデルはツールの強制指定ができないので auto にし、指示文で使わせる
      body:JSON.stringify({model,max_tokens:maxTokens,messages:[{role:"user",content}],...(tool?{tools:[tool],tool_choice:{type:"auto"}}:{})})
    });
    const j=await r.json().catch(()=>({}));
    if(!r.ok){
      const msg=String(j?.error?.message||"");
      // 原因を短い記号にして画面に出せるようにする（キーなどの中身は出さない）
      const reason=r.status===401||r.status===403?"key":/credit balance/i.test(msg)?"credit":r.status===404?"model":r.status===429||r.status===529?"busy":"api";
      console.error("claude api error",model,r.status,j?.error?.type,msg.slice(0,200));
      throw Object.assign(new Error(msg||"api error"),{status:reason==="busy"?429:502,reason});
    }
    const out=(j.content||[]).filter(c=>c.type==="text").map(c=>c.text).join("");
    const used=(j.content||[]).find(c=>c.type==="tool_use");
    return{text:out,input:used&&used.input,stop:j.stop_reason,cost:costYen(model,j.usage)};
  }finally{req.off("close",onClose)}
}

export function sendError(res,e){
  const st=e&&e.status||500;
  if(!e||!e.reason)console.error("handler error",e&&e.name,e&&String(e.message).slice(0,200));
  res.status(st).json({error:st===429?"busy":"failed",reason:e&&e.reason||(e&&e.name==="AbortError"?"aborted":e&&e.name==="SyntaxError"?"format":"server")});
}

export function solvePrompt(grade){
  const g=grade?`小学${grade}年生`:"小学生（学年は問題の内容から判断）";
  return `あなたは小学校の算数が得意な、やさしい先生です。添付の写真に写っている算数の問題を読み取り、${g}向けに解説してください。
守ること:
- その学年までに小学校で習う方法だけを使う。方程式やxを使った式は使わない。必要なら線分図・表・図の言葉で説明する
- 解き方は子どもが読む文。${grade&&grade<=2?"ひらがなを多めに、1文を短く":"短い文で、ていねいに"}
- 教え方のコツは、おうちの人が子どもに教えるときの声かけや手順
- 分数は「4分の3（3/4）」のように書く。単位を忘れない
- 写真が横向きや逆さまでも、向きを頭の中で直して読み取る
- 写真に問題が複数あれば、最大5問まで順に解く
- 読めない・算数の問題ではないときは readable を false にして、reason に理由（撮り直しのコツ）を書く
- figure は、文章題や、問題に図がある問題では必ず入れる（計算だけの問題は none でよい）。小学生に説明するときに、そのまま指さして使える図にする。次のどれか1つを選ぶ。いらなければ {"type":"none"}
  テープ図・線分図: {"type":"tape","style":"tape または line","rows":[{"label":"行の名前（はじめ・あと・あか・しろ など）","parts":[{"text":"表示する文字","value":長さの比に使う数}],"total":"全体の表示（なければ空）","talk":"この行を見せるときの声かけ"}],"caption":"図の一言説明"}
  間の数（いすや木や紙を間をあけて並べる問題。gaps は、間だけなら items-1、両はしにもあきがあれば items+1）: {"type":"intervals","items":ものの数,"gaps":間の数,"itemLabel":"いす","itemText":"2m","gapText":"3m","totalText":"?m","frameLabel":"全体を囲む枠の名前（黒ばん・かべ など。なければ空）","talk":{"items":"ものを数えるときの声かけ","gaps":"間を数えるときの声かけ","total":"全体を求めるときの声かけ"},"caption":""}
  数直線: {"type":"numberline","min":0,"max":20,"step":1,"marks":[{"at":7,"text":"7"},{"at":12,"text":"?"}],"jumps":[{"from":7,"to":12,"text":"+5","talk":"声かけ"}],"talkStart":"","talkEnd":"","caption":""}（marks の1つ目はスタート、2つ目以降はゴール）
  つながる輪・のりしろで重ねてつなぐテープ（リングやくさりをつなぐ、テープを重ねてはる問題）: {"type":"chain","shape":"ring または tape","items":数,"itemLabel":"リング","size":1こ分の外がわのはば（テープは1本の長さ）の数,"sizeText":"8cm","step":1こつなぐごとにふえる長さの数,"stepText":"6cm","innerValue":内がわのはばの数（リングだけ）,"innerText":"内がわ 6cm","overlapText":"のりしろ 2cm（テープだけ）","totalText":"?cm","talk":{"first":"","second":"","rest":"","total":""},"caption":""}
  ○の絵（かけ算・わり算・ひき算、ものの数）: {"type":"dots","cols":5,"groups":[{"count":4,"crossed":0,"label":"1さら","talk":"声かけ"}],"talkCross":"","caption":""}（crossed は、取ったり食べたりして減った数）
- 図の種類は問題に合わせて選ぶ。間をあけてならべる→intervals、輪をつなぐ・テープを重ねてつなぐ→chain、全体と部分・くらべる→tape、たし算ひき算の数の動き→numberline、同じ数ずつ・わけっこ→dots。問題の図に出てくる「もの」の形に近いものを選ぶ
- 図は前から順に少しずつ見せる。talk は、その場面でおうちの人が子どもに話しかける短い言葉（ひらがな多め、1〜2文、答えの数は言わない）
- 図の中に答えをそのまま書かない。わからない所は「?」にする。value は「?」の部分も実際の数を入れる（長さをそろえるため）
JSONだけを返す。形式:
{"readable":true,"reason":"","grade_guess":"小学○年","problems":[{"question":"読み取った問題文","answer":"答え（単位つき）","figure":{"type":"none"},"steps":["手順1","手順2"],"teach":["声かけ・教え方1","教え方2"],"pitfalls":["つまずきやすい点"]}]}`;
}

export function kokugoPrompt(grade){
  const g=grade?`小学${grade}年生`:"小学生（学年は問題の内容から判断）";
  return `あなたは小学校の国語が得意な、やさしい先生です。添付の写真に写っている国語の問題を読み取り、${g}向けに解説してください。
写真が複数枚のときは、文章のページと問題のページが分かれていることがあります。写真の順番にかかわらず、全体をつなげて読んでください。
守ること:
- 写真が横向きや逆さまでも、向きを頭の中で直して読み取る。縦書きは右の行から左の行へ読む
- 問題ごとに、question（設問文。選択肢があれば選択肢も含める）、answer（答え。記述問題は模範解答の一例を、字数の指定があれば守って書く）、evidence（答えの手がかりになる本文の部分）、steps（読み解き方の手順）、points（記述問題で答えに入れるべき要素。記述でなければ空）、teach（おうちの人が子どもに教えるときの声かけや手順）、pitfalls（つまずきやすい点）を書く
- evidence は、本文から必要な部分だけをそのまま短く引用する（1か所40字以内、多くても3か所）。where にその場所（例：「3つ目の段落」「〇〇が△△する場面」）を書く。文章全体を書き写さない
- steps は設問の種類（理由・気持ち・指示語・言いかえ・接続語・要旨・漢字・言葉の意味など）に合った探し方・考え方を、子どもが読める短い文で書く。${grade&&grade<=2?"ひらがなを多めにする。":""}
- figure は使わないので {"type":"none"} にする
- 写真に問題が複数あれば、最大5問まで順に解く
- 読めない・国語の問題ではないときは readable を false にして、reason に理由（撮り直しのコツ）を書く
JSONの形式:
{"readable":true,"reason":"","grade_guess":"小学○年","problems":[{"question":"設問文","answer":"答え","evidence":[{"quote":"本文の引用","where":"場所"}],"steps":["手順1"],"points":["入れる要素"],"teach":["声かけ"],"pitfalls":["つまずき"],"figure":{"type":"none"}}]}`;
}

// 教科を自動で見分ける：算数・国語の両方の決まりを渡し、AIに教科を判断させる（呼び出しは1回のまま）
export function autoPrompt(grade){
  return `写真の問題が「算数」か「国語」かを、まず判断してください。算数なら subject を "math"、国語（読解・漢字・言葉など）なら "ja" にして、下のその教科の決まりと形式に従って答えてください。

【算数のときの決まり】
${solvePrompt(grade)}

【国語のときの決まり】
${kokugoPrompt(grade)}

どちらの教科でも、JSONのいちばん上に "subject" を入れる。`;
}
