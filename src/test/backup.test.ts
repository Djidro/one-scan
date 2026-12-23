import {describe,it,expect} from "vitest";
import {backupJson,rowsCsv,backupFilename,ORDER_COLUMNS} from "@/lib/backup";
describe("backup",()=>{
 it("json includes menu orders shifts",()=>{const j=JSON.parse(backupJson({restaurant:{name:"Cafe"},products:[{name:"V60"}],orders:[{number:1}],shifts:[{id:"s"}],refunds:[],qr:[]}));expect(j.menu[0].name).toBe("V60");expect(j.orders).toHaveLength(1);expect(j.shifts).toHaveLength(1);});
 it("csv escapes and items",()=>{const c=rowsCsv([{number:2,items:[{quantity:2,name:"Latte, hot"}]}],ORDER_COLUMNS);expect(c).toContain("2 x Latte, hot");});
 it("filename",()=>expect(backupFilename("My Cafe!","json",new Date("2026-12-23"))).toBe("stampflow-backup-my-cafe-2026-12-23.json"));
});
