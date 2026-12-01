/* eslint-disable @typescript-eslint/no-require-imports -- Isolated account badge states; no authentication requests. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
function fixture(auth,opened=false){
 const hooks=[];let cursor=0,calls=0;const redirects=[];
 const react={...React,useId:()=>"test-account-menu",useEffect(){},useRef:()=>({current:null}),useState:initial=>{const i=cursor++;if(!(i in hooks))hooks[i]=i===0?opened:initial;return [hooks[i],v=>hooks[i]=typeof v==='function'?v(hooks[i]):v]}};
 const mocks={react,'next/link':{__esModule:true,default:'a'},'next/image':{__esModule:true,default:'img'},'next/navigation':{useRouter:()=>({replace:p=>redirects.push(p)})},'@/lib/supabaseClient':{supabase:{auth:{signOut:async()=>{calls++}}}},'./auth/AuthProvider':{useAuth:()=>auth},'./loginBadge.module.css':{__esModule:true,default:new Proxy({},{get:(_,key)=>key})}};
 const mod={exports:{}};const code=ts.transpileModule(fs.readFileSync('app/components/LoginBadge.tsx','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 vm.runInNewContext('(function(require,module,exports){'+code+'\n})',{setTimeout,clearTimeout,requestAnimationFrame:fn=>fn()})(name=>name in mocks?mocks[name]:require(name),mod,mod.exports);
 return {render(){cursor=0;return mod.exports.default()},html(){return renderToStaticMarkup(this.render())},get calls(){return calls},redirects};
}
function nodes(tree,predicate){if(!tree||typeof tree!=='object')return [];if(Array.isArray(tree))return tree.flatMap(n=>nodes(n,predicate));return [...(predicate(tree)?[tree]:[]),...nodes(tree.props?.children,predicate)]}
test('logged-out badge links directly to login without an account menu',()=>{const html=fixture({user:null}).html();assert.match(html,/href="\/login"/);assert.doesNotMatch(html,/role="menu"/)});
for(const role of ['customer','coach','admin'])test(role+' badge preserves only its permitted account links',()=>{
 const html=fixture({user:{email:'parent@example.test'},role,isAdmin:role==='admin'},true).html();assert.match(html,/href="\/account"/);assert.match(html,/parent@example.test/);
 assert.equal(html.includes('href="/admin"'),role==='admin');assert.equal(html.includes('href="/studio"'),role==='admin');assert.equal(html.includes('href="/manage-classes"'),role==='coach');
});
test('closed menu is inert and logout preserves the existing sign-out and redirect',async()=>{const f=fixture({user:{email:'parent@example.test'}});assert.match(f.html(),/inert=""/);const tree=f.render();const logout=nodes(tree,n=>n.type==='button'&&n.props.role==='menuitem')[0];await logout.props.onClick();assert.equal(f.calls,1);assert.equal(f.redirects[0],'/login')});
module.exports={fixture};
