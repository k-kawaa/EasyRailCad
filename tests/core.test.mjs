import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { View, alignMove, alignmentGuides, angleError, arcIntersections, arcPoint, closestOnSegment, distance, line, moveGeometry,
  rectangle, rectangleCorners, sub, transform } from '../src/geometry.ts'
import { History, emptyLibrary, emptyProject, locatedPorts, origin, primitives } from '../src/model.ts'
import { aligned, checkTrack, connectedPartIds, connectPlacement, mate, portKey, PortIndex, retainedConnections, snapMovedPorts, snapTargets } from '../src/rails.ts'
import { parseLibrary, parsePart, parseProject } from '../src/validation.ts'
import { csv, exportItems, inBounds, limits, orientedPaper, paperBounds, partCounts, plan, pointsPerMm, segments, svg } from '../src/export.ts'
import { pdf } from '../src/pdf.ts'
import { drawings } from '../src/canvas.ts'
import { railTemplate } from '../src/rail-editor.ts'
import { standardBoards, standardFurniture } from '../src/standard-furniture.ts'
import { closedShapeArea, entityDraft } from '../src/draft-properties.ts'
import { gradePercent, inspectElevation, orderedHighTrack, pierSequence, planDoubleSupports, slopePiers, supportMarks } from '../src/elevation.ts'

const readRails = name => JSON.parse(readFileSync(new URL('../data/rails/'+name+'.json',import.meta.url),'utf8'))
const tomix = readRails('tomix').map(part=>parsePart(part))
const fixtures = readRails('test').map(part=>parsePart(part))
const find = model => tomix.find(part=>part.model===model)
const entity = (id,part,pose=origin) => ({id,part,pose,layer:'rail',geometry:[]})
const near = (actual,expected,tolerance=1e-6) => assert.ok(Math.abs(actual-expected)<tolerance,`${actual} ≈ ${expected}`)
test('TOMIX pier sequence follows connected joints and survives project reload',()=>{
  const part=find('HS280-PC(F)')
  const a=entity('one',part),b=entity('two',part,{x:280,y:0,angle:0})
  const connections=connectPlacement(locatedPorts(b),locatedPorts(a),new Set())
  const project={...emptyProject(),entities:[a,b],connections}
  assert.deepEqual(slopePiers.map(pier=>pier.body),[10,15,20,25,30,35,40,45,50,55])
  const {chain}=orderedHighTrack(project,[a,b])
  assert.throws(()=>pierSequence(chain,1,4,false),/あと1本/)
  assert.throws(()=>pierSequence(chain,1,11,false),/P10/)
  assert.throws(()=>pierSequence(chain,4,3,false),/方向/)
  assert.equal(pierSequence(chain,1,3,true).get(a.id).startPier,'P3')
  const level = pierSequence(chain,3,4,false)
  assert.deepEqual(level.get(b.id),{start:28,end:28,startPier:'P4',endPier:'P4'})
  assert.deepEqual(pierSequence(chain,3,4,true).get(a.id),level.get(b.id))
  const changes=pierSequence(chain,1,3,false)
  project.entities=project.entities.map(item=>({...item,elevation:changes.get(item.id)}))
  const restored=parseProject(JSON.parse(JSON.stringify(project)))
  assert.deepEqual(restored.entities.map(item=>item.elevation),[...changes.values()])
  assert.deepEqual(supportMarks(restored.entities,connections).map(mark=>mark.label),['P1','P2','P3'])
  assert.deepEqual(supportMarks(restored.entities,connections,'mm').map(mark=>mark.label),['13 mm','18 mm','23 mm'])
  assert.equal(inspectElevation(restored).joints.length,0)
  restored.entities[1].elevation={start:0,end:0}
  assert.equal(inspectElevation(restored).joints.length,1)
  assert.equal(connectPlacement(locatedPorts(restored.entities[1]),locatedPorts(restored.entities[0]),new Set()).length,0)
  restored.entities[1].elevation.startPier='P1'
  assert.throws(()=>parseProject(restored),/橋脚/)
})
test('crossing check interpolates elevation through curved high track',()=>{
  const a={...entity('high',find('HC280-45-PC(F)')),elevation:{start:13,end:18,startPier:'P1',endPier:'P2'}}
  const x=arcPoint(a.part.geometry[0],-67.5).x
  const b=entity('ground',find('S280(F)'),{x,y:-50,angle:90})
  const project={...emptyProject(),entities:[a,b]}
  const {overlaps}=inspectElevation(project)
  assert.equal(overlaps.length,1)
  near(overlaps[0].at.x,x)
  near(overlaps[0].heightA,15.5)
  near(overlaps[0].heightB,0)
  near(gradePercent(a),5/(70*Math.PI)*100)
})
test('double-track supports span both lanes and share an elevation at each joint',()=>{
  const part=find('DS140(F)')
  const a=entity('one',part),b=entity('two',part,{x:280,y:37,angle:180})
  const ground=entity('under',find('S140(F)'),{x:70,y:-30,angle:90})
  const connections=connectPlacement(locatedPorts(b),locatedPorts(a),new Set())
  const project={...emptyProject(),entities:[a,b,ground],connections}
  assert.equal(connections.length,2)
  assert.throws(()=>orderedHighTrack({...project,connections:connections.slice(0,1)},[a,b]),/両方/)
  const {chain,ends,double}=orderedHighTrack(project,[a,b])
  assert.equal(double,true)
  assert.deepEqual(ends[0].at,{x:0,y:18.5})
  assert.throws(()=>planDoubleSupports(chain,5,16,5,false),/あと1本/)
  const changes=planDoubleSupports(chain,5,12,5,false)
  assert.deepEqual(planDoubleSupports(chain,5,12,5,true).get(a.id),{start:12,end:10,supportPlan:true})
  project.entities=project.entities.map(item=>({...item,elevation:changes.get(item.id)}))
  const restored=parseProject(JSON.parse(JSON.stringify(project)))
  assert.deepEqual(locatedPorts(restored.entities[0]).map(p=>p.height),[5,10,5,10])
  assert.deepEqual(locatedPorts(restored.entities[1]).map(p=>p.height),[12,10,12,10])
  const checks=inspectElevation(restored)
  assert.equal(checks.joints.length,0)
  assert.equal(checks.overlaps.length,2)
  for(const crossing of checks.overlaps)near(crossing.a.id===ground.id?crossing.heightB:crossing.heightA,7.5)
  const marks=supportMarks(restored.entities,connections)
  assert.deepEqual(marks.map(mark=>mark.label),['P1','P1','P1'])
  assert.equal(marks[1].owners.length,2)
  restored.entities[0].elevation.start=8
  restored.entities[0].elevation.end=13
  restored.entities[1].elevation.end=13
  restored.entities[1].elevation.start=20
  assert.deepEqual(supportMarks(restored.entities,connections).map(mark=>mark.label),['P1','P1','P2'])
  assert.deepEqual(supportMarks(restored.entities,connections,'mm').map(mark=>mark.label),['8 mm','13 mm','20 mm'])
})
test('P-number planning advances one exact level when switching from double straight to curve',()=>{
  const straight=entity('straight',find('DS280(F)'))
  const curve=entity('curve',find('DC317-280-45(F)'),{x:280,y:0,angle:0})
  const connections=connectPlacement(locatedPorts(curve),locatedPorts(straight),new Set())
  const project={...emptyProject(),entities:[straight,curve],connections}
  assert.equal(connections.length,2)
  const {chain}=orderedHighTrack(project,project.entities)
  const changes=pierSequence(chain,1,3,false)
  const restored=parseProject(JSON.parse(JSON.stringify({...project,
    entities:project.entities.map(item=>({...item,elevation:changes.get(item.id)}))})))
  assert.deepEqual(supportMarks(restored.entities,connections).map(mark=>mark.label),['P1','P2','P3'])
  assert.deepEqual(supportMarks(restored.entities,connections,'mm').map(mark=>mark.label),['13 mm','18 mm','23 mm'])
  assert.equal(inspectElevation(restored).joints.length,0)
  const reversed=pierSequence(chain,1,3,true)
  assert.deepEqual(reversed.get(curve.id),{start:18,end:13,supportPlan:true})
  assert.deepEqual(pierSequence(chain,1,2,false).get(curve.id),{start:18,end:18,supportPlan:true})
})
test('measurement snap projects to line and arc interiors and clamps to their endpoints',()=>{
  const segment=line({x:20,y:15},{x:20,y:45})
  assert.deepEqual(closestOnSegment(segment,{x:25,y:32}),{x:20,y:32})
  assert.deepEqual(closestOnSegment(segment,{x:25,y:55}),segment.b)
  const arc={kind:'arc',center:{x:3,y:-4},radius:20,start:30,sweep:-60}
  assert.deepEqual(closestOnSegment(arc,{x:30,y:-4}),{x:23,y:-4})
  near(distance(closestOnSegment(arc,{x:3,y:26}),arcPoint(arc,30)),0)
  near(distance(closestOnSegment(arc,{x:3,y:-34}),arcPoint(arc,-30)),0)
  near(distance(closestOnSegment({...arc,sweep:360},{x:-10,y:-4}),{x:-17,y:-4}),0)
  assert.deepEqual(arcIntersections(line({x:-30,y:-4},{x:30,y:-4}),arc),[{x:23,y:-4}])
  assert.deepEqual(arcIntersections(line({x:15,y:-9},{x:15,y:1}),arc),[])
  assert.deepEqual(arcIntersections(line({x:23,y:-9},{x:23,y:1}),arc),[{x:23,y:-4}])
})
test('standard boards and tables retain their actual footprint in saved drawings',()=>{
  const presets=[...standardBoards,...standardFurniture]
  const sizes=[[600,900],[600,300],[1200,450],[1800,450],[1800,600]]
  assert.equal(new Set(presets.map(part=>part.id)).size,presets.length)
  assert.equal(presets.length,sizes.length)
  for(const [index,part] of presets.entries()){
    const [width,depth]=sizes[index]
    assert.equal(part.category,'レイアウトボード・机')
    assert.equal(part.rail,undefined)
    assert.deepEqual(rectangleCorners(part.geometry),[{x:0,y:0},{x:width,y:depth}])
    const table={...entity('table',part,{x:20,y:30,angle:90}),layer:'furniture'}
    const restored=parseProject(JSON.parse(JSON.stringify({...emptyProject(),entities:[table]})))
    assert.deepEqual(restored.entities[0].part,part)
    assert.deepEqual(locatedPorts(restored.entities[0]),[])
    assert.equal(closedShapeArea(restored.entities[0],transform({x:width/2,y:depth/2},table.pose)),width*depth)
    assert.equal(exportItems(restored).length,4)
  }
  const legacy={...standardFurniture[0],category:'家具',revision:1}
  const project=parseProject({...emptyProject(),entities:[entity('old table',legacy)]})
  assert.deepEqual(project.entities[0].part,legacy)
})
test('move snapping joins nearby corners or overlapping parallel edges without changing shape',()=>{
  const table=moveGeometry(rectangle({x:0,y:0},{x:100,y:50}))
  const corner={x:200,y:100}
  const board=moveGeometry(rectangle(corner,{x:350,y:180}))
  const nearCorner=alignMove(table,[board],{x:96,y:46},8,true)
  assert.deepEqual(nearCorner,{delta:{x:100,y:50},mark:corner})
  const walls=moveGeometry([
    line({x:150,y:120},{x:400,y:120}),
    line({x:220,y:70},{x:220,y:300}),
  ])
  const nearEdges=alignMove(table,[walls],{x:224,y:123},8,false)
  assert.deepEqual(nearEdges.delta,{x:220,y:120})
  assert.equal(nearEdges.guides.length,2)
  assert.equal(alignMove(table,[board],{x:-100,y:125},8,true),undefined)
  const rotation={x:0,y:0,angle:30}
  const turned=(a,b)=>line(transform(a,rotation),transform(b,rotation))
  const slope=alignMove(moveGeometry([turned({x:0,y:0},{x:120,y:0})]),
    [moveGeometry([turned({x:10,y:40},{x:200,y:40})])],transform({x:30,y:43},rotation),8,false)
  near(distance(slope.delta,transform({x:30,y:40},rotation)),0)
})
test('custom rail forms derive compatible ports and routes for both curve directions',()=>{
  for(const kind of ['line','arc','turnout']) for(const sweep of [45,-45]){
    const generated=railTemplate(kind,120,280,sweep,9,'user-rail')
    const part=parsePart({...find('S140(F)'),...generated,id:'custom',manufacturer:''},true)
    assert.equal(part.rail.source.state,'user')
    assert.equal(part.rail.ports.length,kind==='turnout'?3:2)
    assert.equal(part.rail.paths.length,kind==='turnout'?2:1)
    if(kind!=='line')near(angleError(part.rail.ports.at(-1).angle),sweep)
  }
})
test('zoom preserves the world anchor and analytic geometry',()=>{
  const view=new View(), at={x:241,y:78}, before=view.world(at)
  view.zoomAt(at,4.2)
  near(distance(view.world(at),before),0)
  const c=find('C280-45(F)').geometry[0]
  near(c.radius,280);near(c.sweep,45)
  near(distance(c.center,arcPoint(c,c.start+c.sweep)),280)
})
test('existing rectangular drawings retain their original dimension anchor in either direction',()=>{
  const first={x:1400,y:900}, opposite={x:200,y:300}
  const shape=rectangle(first,opposite)
  assert.deepEqual(rectangleCorners(shape),[first,opposite])
  assert.equal(rectangleCorners([...shape.slice(0,3),line(shape[3].a,{x:1400,y:880})]),undefined)
  assert.equal(rectangleCorners(rectangle(first,{...opposite,y:first.y})),undefined)
})
test('draft properties use world anchors and find rotated rectangle interiors',()=>{
  const shape={id:'desk',layer:'furniture',geometry:rectangle({x:20,y:10},{x:-80,y:50}),
    pose:{x:100,y:50,angle:90}}
  const draft=entityDraft(shape)
  near(draft.at.x,90);near(draft.at.y,70)
  assert.deepEqual([draft.kind,draft.width,draft.depth,draft.angle],['rect',100,40,90])
  assert.equal(closedShapeArea(shape,{x:70,y:25}),4000)
  assert.equal(closedShapeArea(shape,{x:110,y:25}),undefined)
  const arc={...shape,geometry:[{kind:'arc',center:{x:0,y:0},radius:50,start:10,sweep:-45}]}
  const curve=entityDraft(arc)
  assert.deepEqual([curve.kind,curve.radius,curve.angle,curve.sweep],['arc',50,100,-45])
})
test('alignment guides use screen tolerance and only visible references',()=>{
  const bounds={min:{x:-20,y:-100},max:{x:200,y:100}}
  const first={x:0,y:0}, end={x:140,y:0}, hidden={x:4,y:110}
  const vertical=alignmentGuides({x:4,y:-40},[first,end,hidden],1,bounds)
  assert.deepEqual(vertical,[{axis:'x',reference:first}])
  assert.deepEqual(alignmentGuides({x:4,y:-40},[first],3,bounds),[])
  const horizontal=alignmentGuides({x:80,y:3},[first,end],1,bounds)
  assert.deepEqual(horizontal,[{axis:'y',reference:end}])
})
test('TOMIX dimensions and routes have source evidence and consistent ports',()=>{
  assert.equal(tomix.length, new Set(tomix.map(p=>p.id)).size)
  assert.equal(tomix.length, new Set(tomix.map(p=>p.model)).size)
  for(const part of tomix){
    assert.equal(part.manufacturer,'TOMIX')
    assert.equal(part.rail.source.state,'verified')
    if(part.rail.source.file){
      assert.equal(part.rail.source.file,'tomixrail_standard.pdf')
      assert.ok([1,2].includes(part.rail.source.page))
    } else assert.match(part.rail.source.url,/^https:\/\/www\.tomytec\.co\.jp\//)
    assert.equal(part.rail.gauge,9)
  }
  near(distance(...find('S140(F)').rail.ports.map(p=>p.at)),140)
  near(find('DS280(F)').rail.ports[2].at.y,37)
  near(find('N-PR280-30(F)').rail.ports[2].angle,330)
  near(find('N-PL280-30(F)').rail.ports[2].angle,30)
  assert.deepEqual(find('X37-90(F)').rail.paths.map(p=>[p.from,p.to]),[['A','B'],['C','D']])
})
test('verified track widths survive project snapshots and match vector output',()=>{
  for(const [model,width] of [['S140(F)',18.5],['S140-WP(F)',37],['C280-45-WP(F)',37],['CR391-22.5-WP(F)',37]]){
    const part=find(model)
    assert.equal(part.rail.gauge,9)
    assert.equal(part.rail.envelope.width,width)
    assert.match(part.rail.envelope.source,/^https:\/\/www\.tomytec\.co\.jp\//)
    const project=parseProject(JSON.parse(JSON.stringify({...emptyProject(),entities:[entity('rail',part)]})))
    assert.equal(drawings(project)[0].track.width,width)
    const items=exportItems(project,undefined,true,false)
    assert.equal(items[0].width,width)
    const bounds=limits(items)
    assert.ok(svg(items,bounds).includes(`stroke-width="${width}"`))
    const document=pdf(items,orientedPaper(bounds,210,297,10,1,'auto'))
    near(Number(document.match(/([\d.]+) w/)[1]),width*pointsPerMm)
    if(model.startsWith('S140')){
      near(bounds.max.y-bounds.min.y,width)
      near(bounds.max.x-bounds.min.x,140)
    }
  }
  const part=find('S140-WP(F)')
  const legacy={...part,revision:1,rail:{...part.rail,envelope:undefined}}
  const project=parseProject({...emptyProject(),entities:[entity('legacy',legacy)]})
  assert.equal(project.entities[0].part.rail.envelope,undefined)
  assert.throws(()=>parsePart({...part,rail:{...part.rail,envelope:{width:8,source:'source'}}}),/外形幅/)
})
test('TOMIX elevated catalog separates bridge track and connects both routes at standard spacing',()=>{
  const approach=entity('approach',find('DS280(F)'))
  assert.equal(approach.part.category,'複線（高架対応）')
  assert.equal(find('DC539-502-22.5-SL(F)').category,'複線（高架対応）')
  for(const [model,length] of [['3051',280],['3052',280],['3053',280],['3221',560],['3222',560],['3226',280]]){
    const part=find(model)
    assert.equal(part.category,'高架・複線')
    const bridge=entity('bridge',part,{x:280,y:0,angle:0})
    const ports=locatedPorts(bridge)
    assert.equal(ports.length,4)
    near(distance(ports[0].at,ports[1].at),length)
    near(distance(ports[0].at,ports[2].at),37)
    const connections=connectPlacement(ports,locatedPorts(approach),new Set())
    assert.deepEqual(connections.map(c=>[c.a.port,c.b.port]),[['A','B'],['C','D']])
    assert.equal(parseProject({...emptyProject(),entities:[approach,bridge],connections}).connections.length,2)
  }
  assert.equal(find('HS280-PC(F)').category,'高架・単線')
  for(const [model,radius,sweep] of [['HC391-45-PC(F)',391,45],['HC541-15-PC(F)',541,15]]){
    const part=find(model)
    assert.equal(part.category,'高架・単線')
    assert.equal(part.geometry[0].radius,radius)
    assert.equal(part.geometry[0].sweep,sweep)
    near(distance(arcPoint(part.geometry[0],sweep-90),part.rail.ports[1].at),0)
  }
})
test('bridge deck and braces are schematic marks shared by canvas and vector output',()=>{
  const part=find('3051')
  const legacy={...part,rail:{...part.rail,bridgeStyle:undefined}}
  const bridge=entity('bridge',legacy,{x:12,y:18,angle:90})
  const project=parseProject({...emptyProject(),entities:[bridge]})
  const ports=locatedPorts(project.entities[0])
  near(distance(ports[0].at,ports[2].at),37)
  near(distance(ports[0].at,ports[1].at),280)
  const [drawing]=drawings(project)
  assert.equal(drawing.track.bridge.style,'truss')
  assert.ok(drawing.track.bridge.detail.length>4)
  const items=exportItems(project,undefined,true,false)
  assert.deepEqual(items[0].shape,drawing.track.bridge.deck)
  assert.ok(items.some(item=>item.shape.kind==='line'&&item.color==='#486375'))
  assert.deepEqual(limits(items),drawing.bounds)
  const [concrete]=drawings({...project,entities:[entity('concrete',find('3226'))]})
  assert.equal(concrete.track.bridge.detail.length,0)
  assert.throws(()=>parsePart({...part,rail:{...part.rail,bridgeStyle:'unknown'}}),/橋の表示形式/)
})
test('additional TOMIX curves, turnout and crossings preserve separate routes and published dimensions',()=>{
  for(const [model,radius,sweep] of [['C541-7.5-PC(F)',541,7.5],['C140-30-WT-S(F)',140,30],
    ['C177-60-WT(F)',177,60],['C605-10-WP A(F)',605,10]]){
    near(find(model).geometry[0].radius,radius)
    near(find(model).geometry[0].sweep,sweep)
  }
  for(const [model,length] of [['S18.5-PC(F)',18.5],['S33-PC(F)',33],['S280-WP(F)（ポイント分岐用）',280]]){
    near(distance(...find(model).rail.ports.map(port=>port.at)),length)
  }
  const turnout=find('N-PY280-15(F)')
  assert.deepEqual(turnout.rail.paths.map(({from,to})=>[from,to]),[['A','B'],['A','C']])
  assert.deepEqual(turnout.rail.ports.map(port=>port.angle),[180,15,345])
  for(const [model,length,diagonal] of [['X72.5-30(F)',72.5,72.5],['XR140-15(F)',140,145],['X37-90-WT(F)',37,37]]){
    const part=find(model)
    assert.deepEqual(part.rail.paths.map(({from,to})=>[from,to]),[['A','B'],['C','D']])
    near(distance(part.geometry[0].a,part.geometry[0].b),length)
    near(distance(part.geometry[1].a,part.geometry[1].b),diagonal)
  }
})
test('analytic mating closes an eight-piece circle and rejects cross-standard coupling',()=>{
  const part=find('C280-45(F)'), first=entity('start',part), start=locatedPorts(first)[0]
  let tail=locatedPorts(first)[1]
  for(let i=1;i<8;i++){
    const next=entity(String(i),part,mate(tail,part.rail.ports[0]))
    const [head,end]=locatedPorts(next)
    assert.ok(aligned(tail,head))
    tail=end
  }
  assert.ok(aligned(tail,start))
  near(angleError(tail.angle-start.angle-180),0)
  assert.equal(aligned(tail,{...start,standard:'test-9'}),false)
  assert.equal(fixtures[2].rail.paths.length,2)
})
test('rail snapping holds its candidate within the release radius and commits the chosen port',()=>{
  const part=find('S140(F)'), local=part.rail.ports[0]
  const [a,b]=['a','b'].map((id,i)=>locatedPorts(entity(id,part,{x:i*2,y:0,angle:0}))[1])
  const occupied=new Set()
  assert.equal(snapTargets([a,b],occupied,local,9,{x:143,y:0},1)[0],b)
  assert.equal(snapTargets([a,b],occupied,local,9,{x:159,y:0},1,portKey(a))[0],a)
  assert.deepEqual(snapTargets([a,b],occupied,local,9,{x:162,y:0},1,portKey(a)),[])
  assert.deepEqual(snapTargets([a,b],new Set([portKey(a)]),local,9,a.at,1),[b])
  const duplicate={...a,entity:'overlap'}
  const newPorts=locatedPorts(entity('new',part,mate(a,local)))
  const connection=connectPlacement(newPorts,[a,duplicate],occupied,{source:local.id,target:portKey(duplicate)})
  assert.deepEqual(connection,[{a:{entity:'new',port:'A'},b:{entity:'overlap',port:'B'}}])
  assert.ok(aligned(newPorts[0],duplicate))
})
test('moving coupled rails snaps an open end, rotates the whole assembly, and records the correct joint',()=>{
  const rail=find('S140(F)'), pose={x:0,y:0,angle:12}
  const first=entity('first',rail,pose)
  const second=entity('second',rail,{...transform({x:140,y:0},pose),angle:pose.angle})
  const [head,inside]=locatedPorts(first), [join,tail]=locatedPorts(second)
  const [target]=locatedPorts(entity('fixed',rail,{x:300,y:0,angle:0}))
  const closeTo={x:target.at.x,y:target.at.y+3}, delta=sub(closeTo,tail.at)
  const others=[
    {...target,entity:'occupied',at:closeTo},
    {...target,entity:'incompatible',at:closeTo,standard:'different'},
    {...target,entity:first.id,at:closeTo},
    {...target,entity:'at-used-source',at:{x:closeTo.x+inside.at.x-tail.at.x,y:closeTo.y+inside.at.y-tail.at.y}},
    target,
  ]
  const index=new PortIndex(others), nearPorts=(at,radius)=>index.near(at,radius)
  const occupied=new Set([inside,join,others[0]].map(portKey))
  const moving=new Set([first.id,second.id]), sources=[head,inside,join,tail]
  const snap=snapMovedPorts(sources,nearPorts,occupied,moving,delta,1)
  assert.equal(snap.source,tail)
  assert.equal(snap.target,target)
  near(snap.pose.angle,-12)
  const apply=port=>({...port,at:transform(port.at,snap.pose),angle:port.angle+snap.pose.angle})
  assert.ok(aligned(apply(inside),apply(join)))
  assert.ok(aligned(apply(tail),target))
  assert.deepEqual(connectPlacement(sources.map(apply),[target],occupied,
    {source:tail.id,sourceEntity:tail.entity,target:portKey(target)}),[
    {a:{entity:second.id,port:tail.id},b:{entity:target.entity,port:target.id}},
  ])
  const away=sub({x:target.at.x,y:target.at.y+18},tail.at)
  assert.equal(snapMovedPorts(sources,nearPorts,occupied,moving,away,1),undefined)
  assert.equal(snapMovedPorts(sources,nearPorts,occupied,moving,away,1,snap).target,target)
  assert.equal(snapMovedPorts(sources,nearPorts,occupied,moving,away,2,snap),undefined)
})
test('shallow turnout branches take over the snap and rotate either end of a matching curve',()=>{
  const curve=find('C541-15(F)')
  for(const [model,angle] of [['N-PR541-15(F)',345],['N-PL541-15(F)',15]]){
    const ports=locatedPorts(entity(model,find(model)))
    const [,straight,branch]=ports
    for(const zoom of [1,.6]){
      const candidates=snapTargets(ports,new Set(),curve.rail.ports[0],9,branch.at,zoom,portKey(straight))
      assert.equal(candidates[0],branch)
      const manual=snapTargets(ports,new Set(),curve.rail.ports[0],9,branch.at,zoom,portKey(branch),portKey(straight))
      assert.equal(manual[0],straight)
      for(const local of curve.rail.ports){
        const pose=mate(branch,local)
        near(pose.angle,local.id==='A'?angle:(angle+165)%360)
        const placed=locatedPorts(entity('curve',curve,pose))
        assert.deepEqual(connectPlacement(placed,ports,new Set(),{source:local.id,target:portKey(branch)}),
          [{a:{entity:'curve',port:local.id},b:{entity:model,port:'C'}}])
      }
    }
  }
})
test('editing a connected placement breaks its invalid connection and history restores it',()=>{
  const part=find('S140(F)'), a=entity('a',part),b=entity('b',part,{x:140,y:0,angle:0})
  const source={...emptyProject(),entities:[a,b],connections:[{a:{entity:'a',port:'B'},b:{entity:'b',port:'A'}}]}
  const history=new History(parseProject(source))
  const edited={...source,entities:[a,{...b,pose:{...b.pose,x:141}}]}
  assert.throws(()=>parseProject(edited),/接続/)
  history.commit({...edited,connections:retainedConnections(edited)})
  assert.deepEqual(history.project.connections,[])
  assert.ok(history.undo());assert.equal(history.project.connections.length,1)
  assert.ok(history.redo());assert.equal(history.project.connections.length,0)
})
test('movement includes every physically connected part, while leaving other assemblies alone',()=>{
  const connection=(a,b)=>({a:{entity:a,port:'B'},b:{entity:b,port:'A'}})
  const links=[connection('a','b'),connection('b','c'),connection('c','a'),connection('d','e')]
  assert.deepEqual(connectedPartIds(new Set(['b','note']),links),new Set(['a','b','c','note']))
  assert.deepEqual(connectedPartIds(new Set(['d']),links),new Set(['d','e']))
})
test('track check distinguishes normal open ends from a nearby unconnected joint',()=>{
  const part=find('S140(F)')
  const a=locatedPorts(entity('a',part)), b=locatedPorts(entity('b',part,{x:142,y:0,angle:0}))
  const withGap=checkTrack([...a,...b],[],[])
  assert.equal(withGap.open.length,4)
  assert.deepEqual(withGap.near,[{a:a[1],b:b[0]}])
  const closed=[{a:{entity:'a',port:'B'},b:{entity:'b',port:'A'}}]
  assert.deepEqual(checkTrack([...a,...b],closed,[]),{open:[a[0],b[1]],near:[],closures:[]})
  assert.deepEqual(checkTrack(a,closed,[]),{open:[a[0]],near:[],closures:[]})
  for(const other of [{...b[0],standard:'test'}, {...b[0],angle:225}, {...b[0],at:{x:146,y:0}}]){
    assert.deepEqual(checkTrack([a[1],other],[],[]),{open:[a[1],other],near:[],closures:[]})
  }
})
test('track check reports the TOMIX turnout loop residual separately from open joints',()=>{
  const left=entity('left',find('N-PL541-15(F)'))
  const entities=[left], connections=[]
  const attach=(previous,from,model,to)=>{
    const part=find(model)
    const next=entity(String(entities.length),part,
      mate(locatedPorts(previous).find(port=>port.id===from),part.rail.ports.find(port=>port.id===to)))
    entities.push(next)
    connections.push({a:{entity:previous.id,port:from},b:{entity:next.id,port:to}})
    return next
  }
  const first=attach(left,'C','S72.5(F)','A')
  const curve=attach(first,'B','C541-15(F)','B')
  const upper=attach(attach(curve,'A','S280(F)','A'),'B','S140(F)','A')
  const tail=attach(attach(upper,'B','C541-15(F)','B'),'A','S72.5(F)','B')
  const straight=attach(attach(attach(left,'B','S280(F)','A'),'B','S280(F)','A'),'B','S280(F)','A')
  const right=attach(straight,'B','N-PR541-15(F)','B')
  const ports=entities.flatMap(locatedPorts)
  const check=checkTrack(ports,connections,entities)
  assert.deepEqual(check.open.map(port=>[port.entity,port.id]),[[left.id,'A'],[right.id,'A']])
  assert.equal(check.near.length,0)
  assert.equal(check.closures.length,1)
  const [closure]=check.closures
  assert.deepEqual([closure.a.entity,closure.a.id,closure.b.entity,closure.b.id],[tail.id,'A',right.id,'C'])
  near(closure.distance,.143658413769856)
  near(closure.angle,0)

  const disconnected=checkTrack(ports,connections,entities.filter(e=>e.id!==right.id))
  assert.equal(disconnected.closures.length,0)
  assert.equal(disconnected.near.length,1)
  const shifted=ports.map(port=>port===closure.a?
    {...port,at:{...port.at,x:port.at.x+2},angle:port.angle+3}:port)
  const larger=checkTrack(shifted,connections,entities)
  assert.equal(larger.near.length,0)
  assert.equal(larger.closures.length,1)
  near(larger.closures[0].distance,2.143658413769856)
  near(larger.closures[0].angle,3)
  const overlap={...closure.a,entity:'another'}
  const ambiguous=checkTrack([...ports,overlap],connections,entities)
  assert.equal(ambiguous.closures.length,0)
  assert.equal(ambiguous.near.length,1)
})
test('port queries keep the distance boundary and order across index cells',()=>{
  const part=find('S140(F)')
  const ports=Array.from({length:100},(_,i)=>locatedPorts(entity(String(i),part,{x:128-i*64,y:i%2?3:-3,angle:0}))[0])
  const index=new PortIndex(ports),point={x:-64,y:0}
  for(const radius of [2,3,70,5000])
    assert.deepEqual(index.near(point,radius),ports.filter(p=>distance(p.at,point)<=radius))
})
test('a moved drawing loads its part snapshot independently of the user library',()=>{
  const custom={...find('S140(F)'),id:'user-s140',name:'自作',manufacturer:'',
    rail:{...find('S140(F)').rail,source:{state:'user'}}}
  const lib=parseLibrary({...emptyLibrary(),parts:[custom]})
  const data=JSON.stringify({...emptyProject(),entities:[entity('placed',lib.parts[0])]})
  lib.parts[0].geometry.length=0
  assert.equal(primitives(parseProject(JSON.parse(data)).entities[0]).length,1)
  assert.throws(()=>parseLibrary({...emptyLibrary(),parts:[find('S140(F)')]}))
})
test('PDF page size and 100 mm at 1:1 and 1:2, and SVG and CSV dimensions',()=>{
  const bounds={min:{x:0,y:0},max:{x:100,y:0}}
  const items=[{shape:line(bounds.min,bounds.max),color:'#000000'}]
  for(const factor of [1,2]){
    const document=pdf(items,plan(bounds,210,297,10,factor))
    const page=document.match(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/).slice(1).map(Number)
    near(page[0],210*pointsPerMm);near(page[1],297*pointsPerMm)
    const [,x1,x2]=document.match(/([\d.]+) [\d.]+ m ([\d.]+) [\d.]+ l S/).map(Number)
    near(x2-x1,100*pointsPerMm/factor)
  }
  assert.throws(()=>plan(bounds,100,150,10,1),/収まりません/)
  assert.match(svg(items,bounds),/width="100mm"/)
  assert.match(csv({...emptyProject(),entities:[entity('a',find('S140(F)')),entity('b',find('S140(F)'))]}),
    /"TOMIX","S140\(F\)",".*",2,"標準"/)
  const curve=find('C391-45(F)').geometry[0]
  for(const {a,b,c,d} of segments(curve))for(let i=0;i<=100;i++){
    const t=i/100, u=1-t
    const p={x:u**3*a.x+3*u*u*t*c.x+3*u*t*t*d.x+t**3*b.x,
      y:u**3*a.y+3*u*u*t*c.y+3*u*t*t*d.y+t**3*b.y}
    near(distance(p,curve.center),curve.radius,.001)
  }
})
test('fit to paper chooses the larger usable orientation and centers the whole layout',()=>{
  const bounds={min:{x:-400,y:40},max:{x:600,y:140}}
  const p=orientedPaper(bounds,210,297,10,0,'auto')
  assert.deepEqual([p.width,p.height],[297,210])
  near(p.denominator,1000/277)
  const page=paperBounds(p)
  near((bounds.min.x-page.min.x)/p.denominator,10)
  near(bounds.min.y-page.min.y,page.max.y-bounds.max.y)
  assert.throws(()=>orientedPaper(bounds,210,297,10,1,'auto'),/収まりません/)
})
test('rail joints produce one export marker per visible connection and counts include each placement',()=>{
  const part=find('S140(F)')
  const a=entity('a',part), b=entity('b',part,{x:140,y:0,angle:0})
  const source={...emptyProject(),entities:[a,b,entity('third',find('C541-15(F)'))],
    connections:[{a:{entity:'a',port:'B'},b:{entity:'b',port:'A'}}]}
  const withJoints=exportItems(source,undefined,true,false,true)
  assert.equal(withJoints.length,exportItems(source,undefined,true,false,false).length+1)
  near(withJoints.at(-1).shape.a.x,140);near(withJoints.at(-1).shape.b.x,140)
  const selected=new Set(['a'])
  assert.deepEqual(exportItems(source,selected,true,false,true),exportItems(source,selected,true,false,false))
  assert.deepEqual(partCounts(source,true).map(row=>[row.model,row.count]),[['C541-15(F)',1],['S140(F)',2]])
})
test('print geometry retains the rail footprint, two running rails, furniture and default model labels',()=>{
  const track=entity('track',find('S140(F)'))
  const desk={id:'desk',layer:'furniture',pose:origin,geometry:[line({x:60,y:-35},{x:60,y:35})]}
  const project={...emptyProject(),entities:[desk,track]}
  const items=exportItems(project)
  const [outline,bed]=items
  near(outline.width,18.5)
  assert.ok(bed.width<outline.width)
  const rails=items.filter(({shape})=>shape.kind==='line'&&
    Math.abs(shape.a.x)<1e-6&&Math.abs(shape.b.x-140)<1e-6&&Math.abs(shape.a.y)>4)
  assert.equal(rails.length,2)
  near(distance(rails[0].shape.a,rails[1].shape.a),9)
  assert.deepEqual(items.at(-2).shape,desk.geometry[0])
  assert.equal(items.at(-1).shape.text,'S140(F)')
  const crop={min:{x:10,y:7},max:{x:30,y:9}}
  assert.ok(inBounds(items,crop).includes(outline))
  const bounds=limits(items)
  assert.match(svg(items,bounds),/stroke-width="18\.5"/)
  assert.match(svg(items,bounds),/>S140\(F\)<\/text>/)
  const document=pdf(items,orientedPaper(bounds,210,297,10,1,'auto'))
  assert.match(document,/<53313430284629> Tj/)
  near(Number(document.match(/([\d.]+) w/)[1]),outline.width*pointsPerMm)
})

