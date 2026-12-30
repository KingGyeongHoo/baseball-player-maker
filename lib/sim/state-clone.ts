import type {Game,GameState} from "./types";

const finished=(game:Game)=>game.status==="completed"||game.status==="forfeit";

// Completed games never change again (StateTransferCache relies on the same
// rule). Box scores are about half of a long career, so user actions share
// them with the previous state instead of copying them on the UI thread.
// Only use this where the calendar is read or replaced, never where completed
// games are migrated in place.
export function cloneGameState(input:GameState):GameState{
  const events=input.calendar.events,shared:[number,Game][]=[];
  const pending=events.map((game,index)=>{
    if(!finished(game))return game;
    shared.push([index,game]);return null;
  });
  // 보관 기록은 고치지 않고 새 객체로만 바꾸므로 함께 쓴다
  const s=structuredClone({...input,departedRecords:undefined,calendar:{...input.calendar,events:pending}}) as unknown as GameState;
  if(input.departedRecords)s.departedRecords=input.departedRecords;else delete s.departedRecords;
  for(const [index,game] of shared)s.calendar.events[index]=game;
  return s;
}
