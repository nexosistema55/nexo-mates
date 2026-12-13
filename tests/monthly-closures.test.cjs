const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const section = (start,end) => app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)));
const code = section('function normalizeCloudMonthlyClosure(', 'async function loadCloudData(')
  + section('function renderDashboard()', 'function renderTodayPaymentSummaryRows(')
  + section('function renderMonthlyClosures()', 'function saleLocalPaymentOptions(');
const setup = `
  const CLOUD_DATA_ENABLED=true, MONTHLY_CLOSURES_PAGE_SIZE=10;
  let cloudMonthlyClosuresRevision=0, persistCalls=0, summaryReady=true;
  let state={selectedMonth:'2026-12',activeView:'dashboard',sales:[],customers:[],monthlyClosures:[],monthlyClosuresPage:1};
  const money=value=>'$ '+Number(value).toLocaleString('es-AR');
  const monthLabel=value=>value;
  const formatDateShort=value=>value;
  const htmlAttr=value=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
  const monthlyClosuresPaginationControls=(current,total,count)=>current+'/'+total+' ('+count+')';
  const isUuid=value=>/^[a-f0-9-]{36}$/.test(value);
  const cloudEnabledWithSession=()=>true;
  const persistStateLocalOnly=()=>{persistCalls++;};
  const currentMonthKey=()=>'2026-12',todayIso=()=>'2026-12-13',monthKeyFromDate=value=>value.slice(0,7);
  const renderMonthSelector=()=>{},requestCloudDashboardSummary=()=>{};
  const operatingExpenseRows=()=>[],historicalClosureForMonth=()=>null;
  const sum=(rows,get)=>rows.reduce((n,row)=>n+get(row),0);
  const cachedCloudDashboardSummary=()=>summaryReady?{todayRevenue:0,monthRevenue:19000,monthExpenses:0,
    monthMerchandiseCost:0,receivablesTotal:0,todayPaymentMethods:[]}:null;
  const renderMonthlyChart=()=>{},renderTodayPaymentSummaryRows=()=>{};
  const saleMerchandiseCost=()=>0,saleOutstandingDebt=()=>0,customerInitialDebtOutstanding=()=>0;
  let respond;
  const readCalls=[];
  const supabaseClient={from(table){readCalls.push(table);return {
    select(){return this;},order(){return this;},range(){return new Promise(resolve=>{respond=resolve;});}
  };}};
`;
const row = {id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',month:'2026-10-01',closed_at:'2026-11-04T12:00:00Z',
  summary:{monthRevenue:125000,monthExpenses:0,monthMerchandiseCost:65300,monthResult:59700,monthSalesCount:3}};
function nodeTests() {
  const elements = new Map();
  const get=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',replaceChildren(){this.innerHTML='';}});return elements.get(id);};
  const ctx=vm.createContext({console,document:{getElementById:get,querySelectorAll:()=>[]}});
  vm.runInContext(setup+code,ctx);
  const run=script=>vm.runInContext(script,ctx);
  return (async()=>{
    run('renderDashboard()');
    assert.match(get('monthlyClosuresTable').innerHTML,/Todavía no hay/);
    const pending=run('loadCloudMonthlyClosures()');
    ctx.result={data:[row,{...row,id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',month:'2026-09-01',archived_at:'2026-12-01'}]};
    run('respond(result)');await pending;
    assert.match(get('monthlyClosuresTable').innerHTML,/125\.000/,'Late cloud data renders without selecting another month');
    assert.equal(run('state.monthlyClosures.length'),1,'Archived closures excluded');
    for(const month of ['2026-11','2026-12']) {
      ctx.month=month;run('state.selectedMonth=month;renderDashboard()');
      assert.match(get('monthlyClosuresTable').innerHTML,/2026-10/);
    }
    run("document.getElementById('monthlyClosuresTable').innerHTML='';renderDashboard()");
    assert.match(get('monthlyClosuresTable').innerHTML,/125\.000/,'Cached summary still renders closures');
    run('summaryReady=false;renderDashboard()');
    assert.match(get('monthlyClosuresTable').innerHTML,/125\.000/,'Uncached summary retains closures');
    const previous=get('monthlyClosuresTable').innerHTML;
    const stale=run('loadCloudMonthlyClosures()');run('cloudMonthlyClosuresRevision++;respond({data:[]})');
    assert.equal(await stale,false);assert.equal(get('monthlyClosuresTable').innerHTML,previous);
    const failed=run('loadCloudMonthlyClosures()');run("respond({error:{message:'offline'}})");
    await assert.rejects(failed,/offline/);assert.equal(get('monthlyClosuresTable').innerHTML,previous);
    assert.ok(run("readCalls.every(name=>name==='monthly_closures')"));
    assert.equal(run('persistCalls'),1,'Only local persistence on successful load');
    console.log('PASS: late load, cached/uncached dashboard, month switching, archived rows, stale responses and errors; no remote writes.');
  })();
}
async function browserTests() {
  if(!process.env.PLAYWRIGHT_MODULE)return;
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    for(const width of [1280,390]) {
      const page=await browser.newPage({viewport:{width,height:850}});
      await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:`
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <style>body{font:14px Arial;margin:12px}.table-wrap{overflow:auto}td,th{padding:12px;white-space:nowrap}th{color:#800e1a;text-align:left}</style>
        <h3>Cierres Mensuales</h3><div class="table-wrap"><table><thead><tr><th>Mes</th><th>Ingresos</th><th>Gastos</th><th>Mercaderia</th><th>Resultado</th><th>Ventas</th></tr></thead><tbody id="monthlyClosuresTable"></tbody></table></div>
        <div id="monthlyClosuresPagination"></div><div id="monthlyChart"></div>
        ${['todayRevenue','todayOnlineRevenue','monthRevenue','receivablesTotal','monthResult'].map(id=>`<span id="${id}"></span>`).join('')}`}));
      await page.goto('https://closures.test/');
      await page.addScriptTag({content:setup+code});
      await page.evaluate(()=>{renderDashboard();window.pending=loadCloudMonthlyClosures();});
      await page.evaluate(async row=>{respond({data:[row]});await window.pending;},row);
      assert.match(await page.locator('#monthlyClosuresTable').innerText(),/125\.000/);
      await page.evaluate(()=>{state.selectedMonth='2026-11';renderDashboard();state.selectedMonth='2026-12';renderDashboard();});
      assert.match(await page.locator('#monthlyClosuresTable').innerText(),/2026-10/);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      console.log(`PASS browser ${width}px: saved closures appear after asynchronous load and remain across month changes.`);
      await page.close();
    }
  } finally {await browser.close();}
}
(async()=>{await nodeTests();await browserTests();})().catch(error=>{console.error(error);process.exitCode=1;});
