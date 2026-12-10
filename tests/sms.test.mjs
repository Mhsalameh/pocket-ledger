import { parseSMS, splitCard } from "../sms.js";
const accounts=[{id:"bank",name:"JoB"},{id:"cash",name:"Cash"},{id:"amx7m4yyk",name:"Arab bank"}];
const fixed={items:[{id:"electricity",category:"Bills",amount:33.414},{id:"card-20",name:"Arabi card",category:"Credit card",amount:20},{id:"card-7",name:"Arabi card (second plan)",category:"Credit card",amount:7}]};
const S=[
"مشتريات بقيمة 11.340 دينار أردني من حسابك الرواتب رقم 005*** من CAREEM FOOD  JORDAN  JOR رصيدك الحالي 124.509 دينار أردني.",
"تنفيذ حوالة CliQ بقيمة 50.000 JOD على حسابك الرواتب رقم 005*** الى ESRAA***ALSADI. رصيدك المتوفر  68.059 JOD.",
"سحب نقدي 20.000 دينار أردني من حسابك الرواتب رقم 005*** من خلال صراف DAHET ALRASHEED BRANCH 2 AMMAN  JO. رصيدك المتوفر 28.059 دينار أردني.",
"استلام حوالة CliQ  بقيمة 100.000 JOD لحسابك الرواتب رقم 005*** من  MOHAMMAD *** SALAMEH. رصيدك المتوفر 122.681 JOD.",
"تم دفع فاتورة تسديد فواتير الكهرباء رقم ************ بمبلغ مقداره 32.248 دينار اردني  بتاريخ 04/12/2026",
"JO\nJOD2.000 has been debited from ************ to MOHAMMAD ***********H as CliQ transfer Balance 0.093JOD",
"JO\nJOD100.000 has been credited to *********** from AIDA **** ***** as CliQ transfer Balance 100.093JOD",
"JO\n JOD 26.907 has been debited from ********** on 01/12/2026 as Credit Card Payment Balance 0.093 JOD",
"hello there"];
for(const s of S){const r=parseSMS(s,{accounts,fixed,ownName:"SALAMEH"});console.log(JSON.stringify(r));}
console.log(JSON.stringify(splitCard(26.907,[{fixedId:"card-20",amount:20},{fixedId:"card-7",amount:7}])));
