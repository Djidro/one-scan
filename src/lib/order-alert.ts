export type AlertOrder={id:string;status:string};
export const pendingOrderIds=(orders:readonly AlertOrder[]|undefined)=>new Set((orders??[]).filter(o=>o.status==='Pending').map(o=>o.id));
export const shouldRing=(orders:readonly AlertOrder[]|undefined)=>pendingOrderIds(orders).size>0;
export const pendingKey=(orders:readonly AlertOrder[]|undefined)=>[...pendingOrderIds(orders)].sort().join(',');
export const hasOpenShift=(shifts:readonly {status:string}[]|undefined)=>!!shifts?.some(s=>s.status==='open');
/** Order notifications: waiters only (never owner), only with open shift. */
export const canNotifyOrders=(role:string|undefined,deviceOnly:boolean,shifts:readonly {status:string}[]|undefined)=>(role==='waiter'||deviceOnly)&&hasOpenShift(shifts);
