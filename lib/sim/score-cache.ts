// Sort comparators call their score once per comparison. Scores are pure reads,
// so computing each item once per sort keeps the exact same order.
export function cachedScore<T extends object>(score:(item:T)=>number){
  const values=new Map<T,number>();
  return (item:T)=>{
    let value=values.get(item);
    if(value===undefined){value=score(item);values.set(item,value);}
    return value;
  };
}
