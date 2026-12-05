const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const AddressOrder = require('../desktop/address-order');
assert.deepEqual(['B-1-1','A-1-10','A-1-2','A-1-1'].sort(AddressOrder.compare), ['A-1-1','A-1-2','A-1-10','B-1-1']);

class Element {
    constructor(id) { this.id=id;this.value='';this.dataset={};this.options=[];this.disabled=false;this.listeners={}; }
    set innerHTML(html) {
        this._html=html;
        this.options=[...html.matchAll(/<option value="([^"]*)"/g)].map(m=>({value:m[1]}));
        if(this.options.length)this.value=this.options[0].value;
    }
    get innerHTML(){return this._html||'';}
    addEventListener(type,callback,options={}) { (this.listeners[type]||=[]).push({callback,once:options.once}); }
    showModal(){this.open=true;}
    close(value){
        this.returnValue=value;this.open=false;
        const listeners=this.listeners.close||[];
        this.listeners.close=listeners.filter(x=>!x.once);
        for(const x of listeners)x.callback();
    }
    focus(){this.focusCount=(this.focusCount||0)+1;}
    removeAttribute(){}
}
const nodes={};
const el=id=>nodes[id]||(nodes[id]=new Element(id));
el('kind').value='move';el('product').value='1';el('quantity').value='5';
const context=vm.createContext({document:{getElementById:el},AddressOrder,localStorage:{},
    fetch:()=>new Promise(()=>{}),setInterval:()=>{},setTimeout:()=>{},clearTimeout:()=>{},console,URL,AbortController});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../desktop/renderer.js'),'utf8'),context);
const state={cells:[{address:'B-1-1',capacity:200},{address:'A-1-10',capacity:100},{address:'A-1-2',capacity:100},{address:'A-1-1',capacity:2}],
    products:[{id:1,name:'Вода'}],stocks:[{address:'A-1-10',product_id:1,qty:50},{address:'A-1-2',product_id:1,qty:9},{address:'B-1-1',product_id:1,qty:100}],tasks:[]};
vm.runInContext(`state=${JSON.stringify(state)};connected=true;render=()=>{};updateAddresses();`,context);
assert.equal(el('source').value,'A-1-2'); // Numeric address precedes larger stock at A-1-10.
assert.deepEqual(Array.from(el('source').options,x=>x.value),['A-1-2','A-1-10','B-1-1']);
el('rec').onclick();
assert.equal(el('source').value,'A-1-2');
assert.equal(el('target').value,'A-1-10'); // Earlier A-1-1 cannot fit five units.
// Reserve all stock in A-1-2; recommendation proceeds to the next eligible address.
vm.runInContext(`state.tasks=[{status:'pending',source:'A-1-2',product_id:1,qty:9}];updateAddresses();`,context);
el('rec').onclick();
assert.equal(el('source').value,'A-1-10');
console.log('Natural order, source/target recommendation and reserves: PASS');

// Regression: empty/error banners disappear, while a connection failure is not
// hidden merely by editing the task form.
vm.runInContext('notice("Недостаточно товара");',context);
assert.equal(el('error').hidden,false);
el('quantity').oninput();
assert.equal(el('error').hidden,true);
vm.runInContext('notice("Неверное количество");',context);
el('product').onchange();
assert.equal(el('error').hidden,true);
vm.runInContext('notice("Нет связи",false,"network");',context);
el('product').onchange();
assert.equal(el('error').hidden,false);
vm.runInContext('notice("   ");',context);
assert.equal(el('error').hidden,true);
assert.match(fs.readFileSync(path.join(__dirname,'../desktop/index.html'),'utf8'), /<p id="error"[^>]*hidden><\/p>/);
console.log('Error banner visibility and stale form errors: PASS');

for(const id of ['kind','source','target']) {
    vm.runInContext('notice("Недостаточно товара");',context);
    el(id).onchange();
    assert.equal(el('error').hidden,true);
}

(async()=>{
    const realReq=vm.runInContext('req',context);
    vm.runInContext('refresh=async()=>{};refreshing=false;connected=true;busy=false;clearNotice();req=()=>new Promise(resolve=>globalThis.resolveAction=resolve);',context);
    el('quantity').value='8';
    const cancellation=vm.runInContext('cancelTask(123)',context);
    assert.equal(el('actionConfirm').open,true);
    el('actionConfirm').close('confirm');
    await new Promise(setImmediate);
    assert.ok(el('quantity').focusCount>0);
    assert.equal(el('quantity').disabled,false);
    assert.equal(el('quantity').value,'8');
    context.resolveAction({status:'cancelled'});
    await cancellation;
    assert.equal(vm.runInContext('busy',context),false);
    assert.equal(el('quantity').value,'8');

    vm.runInContext('clearNotice();req=()=>new Promise((resolve,reject)=>globalThis.rejectAction=reject);',context);
    el('quantity').value='1';
    const submission=el('form').onsubmit({preventDefault(){}});
    el('quantity').value='2';el('quantity').oninput();
    context.rejectAction(new Error('Недостаточно товара'));
    await submission;
    assert.equal(el('error').hidden,true);
    assert.equal(el('quantity').value,'2');
    assert.equal(vm.runInContext('busy',context),false);

    context.setTimeout=callback=>{context.fireTimeout=callback;return 1;};
    context.fetch=(url,options)=>new Promise((resolve,reject)=>{
        options.signal.addEventListener('abort',()=>reject({name:'AbortError'}));
    });
    const slow=realReq('/slow');
    context.fireTimeout();
    await assert.rejects(slow,error=>error.isNetwork&&error.message.includes('10 секунд'));
    console.log('Cancel focus, editable quantity, late form errors and network timeout: PASS');
})().catch(error=>{console.error(error);process.exitCode=1;});
