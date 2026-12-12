import { describe, expect, it } from "vitest";
import type { TasteRule } from "../taste.js";
import { evaluateTasteHeldout, type TasteReplay } from "../taste-heldout.js";

const rule: TasteRule = {
  id: "rule-lab-1", text: "Use restrained rather than loud motion.",
  scope: "design-lab-a", count: 3, projects: ["design-lab-a"],
  evidence: [{quote:"It animates too aggressively",source:"user",date:"2026-12-11",project:"design-lab-a"}],
};
const tasks: TasteReplay[] = Array.from({length:8},(_,i)=>({
  id:`hold-${i}`,project:i%2===0?"design-lab-a":"design-lab-b",
  sourceRef:`source:${i}`,task:`Design task ${i}`,
}));

describe("held-out taste transfer—not a second taste database",()=>{
  it("requires eight untouched cases, two projects and separate reviewer family",async()=>{
    const basic={candidate:rule,trainingSources:["training:0"],heldout:tasks,
      generationFamily:"claude",judgeFamily:"gpt",
      generate:async (_:TasteReplay, r?:string)=>r?"good":"bad",
      judge:async (_:TasteReplay, output:string)=>output==="good"};
    await expect(evaluateTasteHeldout({...basic,judgeFamily:"claude"})).rejects.toThrow(/independently/);
    await expect(evaluateTasteHeldout({...basic,heldout:tasks.slice(0,7)})).rejects.toThrow(/eight/);
    await expect(evaluateTasteHeldout({...basic,trainingSources:["source:0"]})).rejects.toThrow(/untouched/);
    await expect(evaluateTasteHeldout({...basic,heldout:tasks.map(t=>({...t,project:"design-lab-a"}))})).rejects.toThrow(/two projects/);
  });
  it("requires multiple genuinely improved held-out outcomes without regressions",async()=>{
    const evidence=await evaluateTasteHeldout({candidate:rule,trainingSources:[],heldout:tasks,
      generationFamily:"claude",judgeFamily:"gpt",
      generate:async(_:TasteReplay, text?:string)=>text?"candidate":"baseline",
      judge:async(task,output)=>output==="candidate"||Number(task.id.slice(-1))<3});
    expect(evidence).toMatchObject({status:"pass",baselinePassed:3,candidatePassed:8,
      regressions:0,realUserProof:false});
    expect(evidence.cases).toHaveLength(8);
    expect(JSON.stringify(evidence)).not.toContain("Design task");
  });
  it("blocks regressions and unavailable independent judges",async()=>{
    const failed=await evaluateTasteHeldout({candidate:rule,trainingSources:[],heldout:tasks,
      generationFamily:"claude",judgeFamily:"gpt",
      generate:async(_,text)=>text?"candidate":"baseline",
      judge:async(task,output)=>output==="candidate"?Number(task.id.slice(-1))!==0:true});
    expect(failed).toMatchObject({status:"rejected",regressions:1});
    const unavailable=await evaluateTasteHeldout({candidate:rule,trainingSources:[],heldout:tasks,
      generationFamily:"claude",judgeFamily:"gpt",
      generate:async()=>{throw Error("quota");},judge:async()=>true});
    expect(unavailable).toMatchObject({status:"unverified",candidatePassed:0});
  });
});
