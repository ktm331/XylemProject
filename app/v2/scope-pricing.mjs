export const ESTIMATE_METHODS = {
  engineering:'Project-specific engineering estimate',
  comparable:'Reviewed comparable project',
  components:'Component quantities and unit costs',
  benchmark:'Government solution benchmark',
  modeled:'Generic size/status model',
};
export const COMPONENTS = ['treatment','transmission','distribution','storage','well','planning/engineering',
  'permitting','land acquisition','mobilization','contingency'];
const LIMIT=1e12;

export function componentTotal(components) {
  if(!Array.isArray(components)||!components.length)throw Error('Enter at least one priced component.');
  const selected=new Set();
  let amount=0;
  for(const item of components){
    if(!COMPONENTS.includes(item.kind)||typeof item.unit!=='string'||!item.unit.trim()||item.unit.length>60||
      !Number.isFinite(item.quantity)||item.quantity<=0||!Number.isFinite(item.unitCost)||item.unitCost<0)
      throw Error('Each component needs a recognized kind, unit, positive quantity and nonnegative USD unit cost.');
    if(item.primary)selected.add(item.primary);
    amount+=item.quantity*item.unitCost;
  }
  if(selected.size>1)throw Error('Mutually exclusive primary solutions must be separate alternatives.');
  if(!Number.isFinite(amount)||amount>LIMIT)throw Error('Component total exceeds the supported range.');
  return Math.round(amount);
}

export function escalate(amount, estimate, index) {
  if(!Number.isFinite(amount)||amount<0||!estimate.year||estimate.currency!=='USD'||
    !index||index.baseYear!==estimate.year||!Number.isInteger(index.targetYear)||index.targetYear<index.baseYear||
    !Number.isFinite(index.baseValue)||index.baseValue<=0||!Number.isFinite(index.targetValue)||index.targetValue<=0||
    index.reviewed!==true||!index.name?.trim()||!index.version?.trim()||!index.scope?.trim())
    throw Error('Escalation needs a reviewed applicable versioned index and matching price basis.');
  let source;
  try{source=new URL(index.source);}catch{throw Error('Invalid escalation index source.');}
  if(source.protocol!=='https:'||source.username||source.password)throw Error('Invalid escalation index source.');
  const result=Math.round(amount*index.targetValue/index.baseValue);
  if(!Number.isSafeInteger(result)||result>LIMIT)throw Error('Escalated cost exceeds the supported range.');
  return result;
}

export function loanSchedule(principal, rate, years, accounts = null) {
  if(!Number.isSafeInteger(principal)||principal<0||!Number.isFinite(rate)||rate<0||rate>1||
    !Number.isInteger(years)||years<1||years>100||accounts!==null&&(!Number.isSafeInteger(accounts)||accounts<=0))
    throw Error('Provide principal, annual rate, term and optional positive account count.');
  const payment=rate===0?principal/years:principal*rate/-Math.expm1(-years*Math.log1p(rate));
  const rows=[];
  let outstanding=principal;
  for(let year=1;year<=years;year++){
    const interest=outstanding*rate;
    const paid=year===years?outstanding:Math.min(outstanding,payment-interest);
    outstanding=Math.max(0,outstanding-paid);
    rows.push({year,interest,principal:paid,payment:paid+interest,outstanding});
  }
  return {rows,annual:payment,monthlyPerAccount:accounts===null?null:payment/12/accounts};
}
