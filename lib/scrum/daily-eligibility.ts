/** Only nonterminal stories belong in the operational Daily agenda. */
export function isDailyStoryEligible(stage:string):boolean{return stage!=="closed"&&stage!=="cancelled";}
