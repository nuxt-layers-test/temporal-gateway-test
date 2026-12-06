import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
const origin='http://127.0.0.1:3121'
const enabled=process.env.TG_PRESENTATION_ENABLED==='true'
const sizes=[[320,640],[390,844],[768,1024],[1024,768],[1440,900],[1920,1080]]
test('independent optional presentation, scope, semantics, responsiveness and accessibility',{timeout:180000},async()=>{
  assert.equal((await fetch(origin+'/api/temporal-operations')).status,403)
  const browser=await chromium.launch(process.platform==='win32'?{channel:'msedge'}:{})
  try{
    for(const mode of ['light','dark']){
      const context=await browser.newContext({colorScheme:mode,viewport:{width:390,height:844},hasTouch:true})
      try{
        const page=await context.newPage()
        await page.goto(origin)
        if(!enabled){await page.getByText('Presentation disabled.').waitFor();assert.equal(await page.locator('.temporal-panel').count(),0);continue}
        await page.getByRole('alert').filter({hasText:'Installation administrator access is required.'}).waitFor()
        assert.equal(await page.getByRole('navigation',{name:'Temporal operations navigation'}).count(),0)
        await context.addCookies([{name:'tg-fixture',value:process.env.TG_PRESENTATION_TOKEN,url:origin,httpOnly:true}])
        await page.reload()
        await page.waitForFunction(dark=>document.documentElement.classList.contains('dark')===dark,mode==='dark')
        const health=page.getByRole('status').filter({hasText:/^(Ready|Degraded or unavailable|Not configured)$/})
        await health.waitFor()
        if(process.env.TG_EXPECT_PRESENTATION_READY==='yes')assert.equal(await health.textContent(),'Ready')
        const api=await context.request.get(origin+'/api/temporal-operations')
        assert.equal(api.status(),200)
        assert.match(api.headers()['cache-control'],/no-store/)
        const data=await api.json()
        assert.equal(data.namespace,'nl-temporal-gateway-test')
        if(process.env.TG_EXPECT_PRESENTATION_READY==='yes'){assert.equal(data.state,'ready');assert.ok(data.observedAt)}
        assert.equal((await context.request.post(origin+'/api/temporal-operations')).ok(),false)
        const nav=page.getByRole('navigation',{name:'Temporal operations navigation'})
        const select=async name=>{
          const link=nav.getByRole('link',{name,exact:true})
          await link.focus();await page.keyboard.press('Enter')
          await page.getByRole('heading',{level:2,name,exact:true}).waitFor()
          assert.equal(await link.getAttribute('aria-current'),'page')
        }
        const axe=async()=>{const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();assert.deepEqual(result.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),[])}
        await axe()
        await select('Workers');await page.getByText(/Recent provider pollers/).waitFor();await axe()
        await select('Executions and schedules');await page.getByText(/First provider page only/).waitFor();await axe()
        for(const [width,height] of sizes){
          await page.setViewportSize({width,height})
          const targets=[...await nav.getByRole('link').all(),page.getByRole('searchbox'),page.getByRole('button',{name:'Refresh observations'})]
          for(const target of targets){const box=await target.boundingBox();assert(box&&box.width>=44&&box.height>=44,'44px target')}
          assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'no page overflow')
        }
        await select('Failures and reconciliation');await page.getByText(/Uncertain operation receipts/).waitFor();await axe()
        assert.equal(await page.getByRole('button',{name:/^(cancel|drain|retry|force success)$/i}).count(),0)
        // Separate rendering fixture; never provider acceptance.
        const ref='nl-v1-execution-'+'a'.repeat(64)
        const view={...data,state:'ready',observedAt:'2026-12-06T12:00:00.000Z',queue:{name:'temporal-gateway-test-operations',state:'observed',workflowPollers:0,activityPollers:0},inventory:{state:'observed',coverage:'first-page-only',executions:[{reference:ref,status:'FAILED'}],schedules:[]}}
        let fixtureMode='records'
        await page.route('**/api/temporal-operations',route=>route.fulfill(fixtureMode==='failure'?{status:503,json:{}}:{json:fixtureMode==='unavailable'?{...view,state:'degraded',observedAt:null,inventory:{state:'unknown',coverage:'unavailable',executions:null,schedules:null}}:view}))
        await select('Executions and schedules')
        await page.getByRole('button',{name:'Refresh observations'}).click()
        const table=page.getByRole('table',{name:'Executions',exact:true})
        await table.getByRole('cell',{name:ref,exact:true}).waitFor()
        await table.getByRole('cell',{name:'Failed',exact:true}).waitFor()
        await page.getByRole('searchbox').fill('no-match')
        await page.getByText('No displayed records match this search.',{exact:true}).waitFor()
        fixtureMode='unavailable';await page.getByRole('button',{name:'Refresh observations'}).click()
        await page.getByText('Unavailable — not an empty result.',{exact:true}).first().waitFor()
        assert.equal(await page.getByText('No matching Gateway references on this page.',{exact:true}).count(),0)
        fixtureMode='failure';await page.getByRole('button',{name:'Refresh observations'}).click()
        await page.getByRole('alert').filter({hasText:'The observation request failed.'}).waitFor()
        assert.equal(await table.count(),0)
      }finally{await context.close()}
    }
  }finally{await browser.close()}
})
