/* eslint-disable @typescript-eslint/no-require-imports -- Deterministic confirmation lifecycle and request-count tests. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),{renderToStaticMarkup}=require('react-dom/server');
function fixture(href='http://localhost/account?tab=bookings&view=classes&refresh=bookings&addition=group',statuses=['complete']){
 const slots=[],timers=new Map();let cursor=0,effect,cachedDeps,cleanup,node;const calls={reads:0,refreshes:0,invalidations:0};
 const window={location:{href},history:{state:{},replaceState(_state,_title,url){window.location.href=new URL(url,window.location.href).href;}}};
 const react={useRef(initial){const i=cursor++;return slots[i]??=( {current:initial} );},useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value}]},useEffect(fn,deps){const changed=!cachedDeps||deps.some((d,i)=>d!==cachedDeps[i]);if(changed){cachedDeps=deps;effect=fn}}};
 const cache={changeVersion:0,invalidate:()=>calls.invalidations++},props={onCompleted:async()=>{calls.refreshes++},onViewBilling(){}};
 const styles=new Proxy({},{get:(_target,key)=>String(key)});
 const mocks={react,'./AccountBillingCache':{useAccountBillingCache:()=>cache},'./accountAdditionConfirmation.module.css':{default:styles}};
 let timerId=0;
 const code=ts.transpileModule(fs.readFileSync('components/AccountAdditionConfirmation.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,mod={exports:{}};
 vm.runInNewContext('(function(require,module,exports){'+code+'\n})',{window,URL,AbortController,setTimeout:fn=>{const id=++timerId;timers.set(id,fn);return id},clearTimeout:id=>timers.delete(id),fetch:async()=>{calls.reads++;const state=statuses.length>1?statuses.shift():statuses[0];return {ok:true,json:async()=>({state,programme:'competition',childName:'Test Student',classes:['Tuesday 6–8 pm'],currency:'gbp',joiningAmount:1200,monthlyAmount:14369,renewalAt:'2026-12-23T12:00:00Z'})}}})(name=>mocks[name]??require(name),mod,mod.exports);
 function render(){cursor=0;node=mod.exports.default(props);if(effect){const pending=effect;effect=null;cleanup?.();cleanup=pending();}return node;}
 async function flush(){for(let n=0;n<12;n++)await Promise.resolve();render();}
 async function tick(){const entries=[...timers];timers.clear();for(const [,fn]of entries)fn();await flush();}
 render();
 const markup=()=>node?renderToStaticMarkup(node):'';
 function dismiss(element=node){if(!element||typeof element!=='object')return false;if(element.props?.['aria-label']==='Dismiss booking confirmation'){element.props.onClick();render();return true;}const children=element.props?.children;for(const child of Array.isArray(children)?children:[children]){if(Array.isArray(child)){for(const nested of child)if(dismiss(nested))return true;}else if(dismiss(child))return true;}return false;}
 return {calls,window,flush,tick,render,markup,dismiss,timers,recordChange:()=>{cache.changeVersion++;render()},stop:()=>cleanup?.()};
}
test('successful addition displays actual receipt and consumes its URL without replay on refresh',async()=>{
 const f=fixture();await f.flush();assert.match(f.markup(),/Your class has been added/);assert.match(f.markup(),/£12\.00/);assert.match(f.markup(),/£143\.69/);assert.match(f.markup(),/Test Student/);assert.equal(f.calls.reads,1);assert.equal(f.calls.refreshes,0);assert.equal(f.calls.invalidations,0);
 const url=new URL(f.window.location.href);assert(!url.searchParams.has('addition'));assert(!url.searchParams.has('refresh'));assert.equal(url.searchParams.get('tab'),'bookings');assert.equal(url.searchParams.get('view'),'classes');
 f.render();await f.flush();assert.equal(f.calls.reads,1);
 const refreshed=fixture(f.window.location.href);await refreshed.flush();assert.equal(refreshed.calls.reads,0);assert.equal(refreshed.markup(),'');
});
test('processing does bounded checks, never claims success or silently polls ordinary account views',async()=>{
 const f=fixture(undefined,['processing']);await f.flush();for(let n=0;n<6;n++)await f.tick();assert.equal(f.calls.reads,5);assert.equal(f.timers.size,0);assert.match(f.markup(),/Confirming your added classes/);assert(!f.markup().includes('Payment today'));assert.equal(f.calls.refreshes,0);
 f.render();await f.flush();assert.equal(f.calls.reads,5);f.stop();
});
test('delayed completion refreshes class/billing data exactly once',async()=>{
 const f=fixture(undefined,['processing','complete']);await f.flush();await f.tick();assert.match(f.markup(),/Your class has been added/);assert.equal(f.calls.refreshes,1);assert.equal(f.calls.invalidations,1);await f.tick();f.render();await f.flush();assert.equal(f.calls.reads,2);assert.equal(f.calls.refreshes,1);
});
test('dismissal hides the notice and stops pending confirmation checks',async()=>{
 const f=fixture(undefined,['processing']);await f.flush();assert(f.dismiss());await f.tick();assert.equal(f.markup(),'');assert.equal(f.calls.reads,1);
});
test('failed group does not show a successful payment receipt',async()=>{
 const f=fixture(undefined,['failed']);await f.flush();assert.match(f.markup(),/needs a check/);assert(!f.markup().includes('Payment today'));assert(!f.markup().includes('Your class has been added'));assert.equal(f.calls.reads,1);
});

test('a subsequent successful class or subscription change dismisses the old addition receipt',async()=>{
 const f=fixture();await f.flush();assert.match(f.markup(),/Your class has been added/);
 f.recordChange();await f.flush();assert.equal(f.markup(),'');assert.equal(f.calls.reads,1);
 f.render();await f.flush();assert.equal(f.markup(),'');assert.equal(f.calls.reads,1);
});

test('a subsequent successful change stops processing checks and prevents a stale success notice',async()=>{
 const f=fixture(undefined,['processing','complete']);await f.flush();assert.equal(f.timers.size,1);
 f.recordChange();await f.flush();await f.tick();assert.equal(f.markup(),'');assert.equal(f.calls.reads,1);assert.equal(f.timers.size,0);assert.equal(f.calls.refreshes,0);
});
