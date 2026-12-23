export type AlertOrder={id:string;status:string};
export const pendingOrderIds=(orders:readonly AlertOrder[]|undefined)=>new Set((orders??[]).filter(o=>o.status==='Pending').map(o=>o.id));
export const shouldRing=(orders:readonly AlertOrder[]|undefined)=>pendingOrderIds(orders).size>0;
export const pendingKey=(orders:readonly AlertOrder[]|undefined)=>[...pendingOrderIds(orders)].sort().join(',');
