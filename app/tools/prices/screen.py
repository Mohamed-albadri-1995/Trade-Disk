# Price research: is what stands on the screen what the data says? python3 screen.py <report.html> <what screen.mjs wrote> [-q | -v]
# recheck.py compares the data inside the page with the raw price files; this compares every number, word, colour and
# triangle a reader sees with that data, with its own rounding and its own idea of what belongs where.
# -q shows only how many things differ and never what they say. -v lists every kind that was compared.
import base64,gzip,json,re,sys
from collections import Counter
from decimal import Decimal,ROUND_HALF_UP
V=json.loads(gzip.decompress(base64.b64decode(re.search(r'id="data">([^<]*)<',open(sys.argv[1]).read()).group(1)))); READ=json.load(open(sys.argv[2])); said,errors=READ['said'],READ['errors']
D=lambda x,d:str((Decimal(x)+Decimal('1e-9').copy_sign(Decimal(x))).quantize(Decimal(1).scaleb(-d),ROUND_HALF_UP)); pc=lambda x,d=1:D(100*x,d)+'%'
def sg(x,d=1): t=D(abs(x),d); return ('' if float(t)==0 else '−' if x<0 else '+')+t
H=[(T['key'],h) for T in V['tracks'] for h in T['horizons']]; hold=lambda k,h:'Until the close' if h=='close' else f'{h} minutes' if k=='intraday' else '1 day' if h==1 else f'{h} days'
MON='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(); day=lambda d:f"{int(d[8:])} {MON[int(d[5:7])-1]} {d[:4]}"; when=lambda k,r:f"{day(r['d'])[:-5]}, {r['e']//60:02d}:{r['e']%60:02d}" if k=='intraday' and r.get('e') else day(r['d'])
up=lambda r:r['hi']/(r['hi']+r['lo']) if r['hi']+r['lo']>0 else .5; mean=lambda l:sum(l)/len(l); n=Counter(); bad=[]
def eq(what,a,b):
    n[what]+=1
    if a!=b: bad.append((what,a,b))
def tup(s): return s.split('|')
def total(a,b):      # the sum as printed has to be right
    for d in(1,2,3):
        if abs(float(D(100*a,d))-float(D(100*b,d))-float(D(100*(a-b),d)))<1e-9 or d==3: return f'{pc(a,d)} − {pc(b,d)} = {sg(100*(a-b),d)}'
def size(x):      # a distance in U
    return '0' if x<.005 else D(x,0) if x>=100 else D(x,1) if x>=9.95 else D(x,2)
def likely(s): return 'Too few finds to say how sure this is.' if s['low'] is None else f"Likely between {sg(100*s['low'])} and {sg(100*s['high'])}"
def whole(x,c):      # a find that could not be compared counts as nothing: right as printed, and on the right side of the 5 points
    if c['compared']==c['total']: return ''
    m,t=c['compared'],c['total']
    for d in(1,2,3):
        a,b=float(D(100*x,d)),float(D(100*x*m/t,d))
        if d==3 or (float(D(a*m/t,d))==b and (abs(b)>=5)==(abs(100*x*m/t)>=5-1e-9)): return f'|Over all finds: {sg(100*x,d)} × {m:,} ÷ {t:,} = {sg(100*x*m/t,d)}'
def ratio(z,b):
    d=2
    while d<4 and not b and float(D(abs(z),d))>=1.5: d+=1
    return sg(z,d)
word={1:'▲ Up',-1:'▼ Down',0:'Normal'}; UNSURE=('Insufficient data','Not testable with current coverage')
def money(x): return '–' if x is None else f'${D(x/1e9,1)}B' if x>=1e9 else f'${D(x/1e6,1 if x<1e7 else 0)}M' if x>=1e6 else f'${D(x/1e3,0)}K'
def table(what,t,rows):
    eq(what+': number of rows',len(t),len(rows))
    for a,b in zip(t,rows): eq(what,[c.replace('\u202f',' ') for c in a['cells']],b)
def link(k,r): return f"{r['s']} ›|{when(k,r)}"
for P in said:
    if P['at']=='home':
        w=V.get('verdict'); eq('up to when',[x for x in P['notes'] if x.startswith('Numbers')],[f"Numbers up to {day(w['numbers'])}, new after every trading day.|Verdicts of {day(w['until'])}, new once a month. The next one comes after {day(w['next'])}."] if w else [])
        for (k,h),t in zip(H,P['holds']): x=max(c['periods'] for c in V['cards'][str(h)]); eq('holding times',t.replace(' main test','').replace('|main test',''),f"{hold(k,h)}|{x} separate time periods, enough|›" if x>=10 else f"{hold(k,h)}|{x} of the 10 separate time periods needed|›")
        continue
    if P['at']=='ruler':
        for T,s in zip(V['tracks'],P['sections'][1:]):
            BAD={'too-few':'Too few moves','no-u':'U often missing','too-long':'Too rare','too-short':'Too common',None:'Fair'}; w=[['','Held, and bought at','Strong up','Strong down','Together']]
            for h in T['horizons']:
                for a in V['ruler'][f"{T['key']}|{h}"]['at']: w.append(['',f"{hold(T['key'],h)}|{a['minute']//60:02d}:{a['minute']%60:02d} · {a['moves']:,} moves",*[pc(a[q]) if a[q] is not None else '–' for q in('up','down')],(pc(a['strong']) if a['strong'] is not None else '–')+'|'+BAD[a['why']]])
            table('check of U',s['tables'][0],w)
        continue
    k,h=H[P['i']]; C=[c for c in V['cards'][str(h)] if not c.get('gone')]; gone=len(V['cards'][str(h)])-len(C); track='Intraday' if k=='intraday' else 'Swing'
    if P['at']=='cards':
        eq('title of the cards',P['h1'],f'{track}: {hold(k,h).lower()}'); eq('number of cards',len(P['sections']),len(C)); eq('deleted screeners are told',[x for x in P['notes'] if 'deleted' in x],[f"{gone} deleted or changed screener{'s are' if gone>1 else ' is'} not shown, but still counted: otherwise the others would look better than they are."] if gone else [])
        for c,s in zip(C,P['sections']):
            eq('card: name and label',(s['h2'][0],s['pill']),(c['name'],c['label'])); eq('card: headline',s['h2'][1],c['headline']); eq('card: text',c['text'] in s['p'],True); eq('card: not on an exchange',[x for x in s['p'] if 'US exchange' in x],[f"Only stocks on a US exchange are judged. Left out: {c['outside']:,} other find{'s' if c['outside']>1 else ''}."] if c['outside'] else [])
            if not c['compared']: eq('card without finds',(s['diffs'],s['res'],s['tris']),([],[],[])); continue
            S=c['space']; taps=[]
            for q,w in(('up',1),('down',-1)): taps+=[f"1. Screener strength|{pc(sum(r['b']==w for r in c['rows'])/len(c['rows']))}|›|{sum(r['b']==w for r in c['rows']):,} / {len(c['rows']):,} finds|Higher is better",f"2. Similar stocks|{pc(mean([mean([x['b']==w for x in r['c']]) for r in c['rows']]))}|›|{sum(x['b']==w for r in c['rows'] for x in r['c']):,} / {sum(len(r['c']) for r in c['rows']):,} stocks|Normal level"]
            taps+=[f"Screener|{pc(S['rate'])}|›|above, {pc(1-S['rate'],0)} below",f"Similar stocks|{pc(S['normal'])}|›|above, {pc(1-S['normal'],0)} below"]
            if c.get('other'): taps.append(f"Extra check: other industries|›|{c['other']['compared']:,} finds with too few similar stocks in their own industry. Not part of the result above.")
            clean=lambda t:t.replace('›|','›|').replace('% ›','%|›'); [eq('card: percentages and counts',clean(a),b) for a,b in zip(s['taps'],taps)]; eq('card: number of percentages',len(s['taps']),len(taps))
            says='Too early to say' if S['side'] is None else 'No side clearly wins' if not S['side'] else f"{'▲' if S['side']>0 else '▼'} {'So far the' if c['up' if S['side']>0 else 'down']['label'] in UNSURE else 'The'} {'up' if S['side']>0 else 'down'} side wins"
            for a,b in zip(s['diffs'],[f"3. Difference|{sg(100*(c[q]['rate']-c[q]['normal']))} percentage points|{total(c[q]['rate'],c[q]['normal'])}|{likely(c[q])}{whole(c[q]['rate']-c[q]['normal'],c)}" for q in('up','down')]+[f"Difference|{sg(100*(S['rate']-S['normal']))} percentage points|{total(S['rate'],S['normal'])}|{likely(S)}{whole(S['rate']-S['normal'],c)}|{says}"]): eq('card: differences and ranges',a,b)
            for q,a in zip(('up','down'),s['res']):
                x=c[q]; w=[('▲ Buying' if q=='up' else '▼ Short selling'),x['label'],'Held to the end, after costs',f"{x['held']:,} finds"+(', also those without similar stocks' if x['held']>c['compared'] else ''),'–' if x['hold'] is None else sg(100*x['hold'])+'% per find']
                if x['open']: w.append(f"{x['open']:,} find{'s' if x['open']>1 else ''} without a known end {'are' if x['open']>1 else 'is'} not in this average."+('' if x['lost'] is None else f" Counted as a total loss, it would be {sg(100*x['lost'])}%."))
                if q=='down': w.append('Borrowing not verified.')
                eq('card: buying and short selling',tup(a),w+x['why'])
            for (label,a,b),v in zip(s['tris'],(S['rate'],S['normal'])):      # the triangles: heights in the same proportion as the shares, never cut off without need
                top=48-float(re.findall(r'75,([\d.]+)',a)[0]); low=float(re.findall(r'75,([\d.]+)',b)[0])-48; eq('triangles: words',pc(v) in label and pc(1-v) in label,True); eq('triangles: heights',(abs(top-1-min(46,62*v))<1e-6,abs(low-1-min(46,62*(1-v)))<1e-6),(True,True))
        continue
    c=C[P['c']]; other=P['t']==6; X=c['other'] if other else c; R=X['rows']; S=X['space'] if not other or 'space' in X else None
    if P['at']=='tap':
        eq('title of a list',(P['h1'],P['sub']),({0:'Screener strength',1:'Similar stocks',2:'Screener strength',3:'Similar stocks',4:'Space above the entry',5:'Similar stocks: space above',6:'Extra check: other industries'}[P['t']],f"{c['name']} · {hold(k,h)}")); T=P['sections']; q='up' if P['t'] in(0,1) else 'down'; w=1 if q=='up' else -1
        u=sum(r['b']==1 for r in R); d=sum(r['b']==-1 for r in R)
        if P['t'] in(0,2):
            t=[['#','Stock','Move','Its U','÷ U','Result']]; j=0
            for name,b in(('Strong up',1),('Strong down',-1),('Normal',0)):
                l=[r for r in R if r['b']==b]; t.append([name])
                for r in l: j+=1; t.append([f'{j:,}',f"{r['s']}|{when(k,r)}",sg(100*r['m'])+'%',pc(r['u']),ratio(r['z'],b),word[b]])
                t.append([name,f'{len(l):,}'])
            table('strength: every find',T[0]['tables'][0],t+[['All finds',f'{len(R):,}']]); eq('strength: totals',T[1]['tables'][0][1]['cells'],['','Total',*[f'{x:,}' for x in(u,d,len(R)-u-d,len(R))]]); x=u if w>0 else d; eq('strength: calculation',T[1]['calcs'],[f'{x:,} ÷ {len(R):,} = {pc(x/len(R))}'])
            eq('left out: how many',T[2]['h3'][0],f"Finds left out: {len(c['left']):,}")
            zero=c['total']-c['compared']; off=c['outside']; wait=len(c['left'])-zero-off; many=lambda n,one,more:f'{n:,} {one if n==1 else more}'
            eq('left out: how they count',T[2]['p'][0],'Every find was counted.' if not c['left'] else f"{c['compared']:,} counted + {len(c['left']):,} left out = {c['compared']+len(c['left']):,} finds. The percentages leave them out."+(f" For the label, {many(zero,'counts','count')} as 0, no advantage." if zero else '')+('' if not wait else f" {many(wait,'came too late that day and does not count','came too late that day and do not count')}." if k=='intraday' else f" {many(wait,'is not over yet and does not count','are not over yet and do not count')}.")+(f" {many(off,'is not on a US exchange and does not count','are not on a US exchange and do not count')}." if off else ''))
            if c['left']: table('left out: every find',T[2]['tables'][0],[['#','Stock','Why']]+[[f'{j+1:,}',f"{r['s']}|{when(k,r)}",V['reasons'].get(r['why'],r['why'])+(f"|Same industry: {r['same']} · other industries: {r['others']}" if r['why']=='few-similar' else '')] for j,r in enumerate(c['left'])])
            for r in T[0]['tables'][0][1:]:      # colours: only the side that was tapped
                if len(r['cells'])==6: eq('strength: coloured rows',r['cls'],('hit '+('up' if w>0 else 'dn')) if r['cells'][5]==word[w] else '')
        elif P['t'] in(1,3):
            even=len({len(r['c']) for r in R})==1; t=[['#','Find','Strong up','Strong down','Normal','All']+([] if even else [('Strong up' if w>0 else 'Strong down')+' %'])]
            for j,r in enumerate(R): a,b=(sum(x['b']==y for x in r['c']) for y in(1,-1)); t.append([f'{j+1:,}',link(k,r),str(a),str(b),str(len(r['c'])-a-b),str(len(r['c']))]+([] if even else [pc((a if w>0 else b)/len(r['c']),0)]))
            table('similar stocks: every find',T[0]['tables'][0],t); a,b,z=(sum(x['b']==y for r in R for x in r['c']) for y in(1,-1,0)); eq('similar stocks: totals',T[1]['tables'][0][1]['cells'],['','Total',*[f'{x:,}' for x in(a,b,z,a+b+z)]])
            s=sum(100*sum(x['b']==w for x in r['c'])/len(r['c']) for r in R); f=lambda v:(lambda t:t[:-2] if t.endswith('.0') else t)(f'{float(D(v,1)):,.1f}'); eq('similar stocks: calculation',T[1]['calcs'],[f"{(a if w>0 else b):,} ÷ {a+b+z:,} = {pc(s/100/len(R))}" if even else f"{f(s)}% ÷ {len(R):,} finds = {pc(s/100/len(R))}"])
        elif P['t']==4:
            l=sorted(R,key=lambda r:r['s']); l.sort(key=lambda r:r['d'],reverse=True); t=[['#','Stock','Highest','Lowest','Space above']]+[[f'{j+1:,}',f"{r['s']}|{when(k,r)}",('+' if r['hi']>=.005 else '')+size(r['hi'])+' U',('−' if r['lo']>=.005 else '')+size(r['lo'])+' U',pc(up(r))] for j,r in enumerate(l)]
            table('space: every find',T[0]['tables'][0],t+[[f'Average of {len(R):,} finds',pc(S['rate'])]]); m=re.match(r'([\d.]+) ÷ \(([\d.]+) \+ ([\d.]+)\) = ([\d.]+%)$',T[1]['calcs'][0]); a,b,z=float(m[1]),float(m[2]),float(m[3]); eq('space: the worked example is right as printed',(a==b,pc(a/(b+z))),(True,m[4])); who=re.search(r'for example (.*?):',' '.join(T[1]['p']))[1]; e=next((r for r in l if r['s']==who and pc(up(r))==m[4]),dict(hi=-1,lo=-1)); eq('space: the worked example is that find',(abs(e['hi']-a)<.0051,abs(e['lo']-z)<.0051),(True,True))
            eq('space: calculation',T[1]['calcs'][1],f"{int(D(sum(100*up(r) for r in R),0)):,}% ÷ {len(R):,} = {pc(S['rate'])}"); more,less=sum(r['hi']>r['lo'] for r in R),sum(r['hi']<r['lo'] for r in R); eq('space: further above, further below',f'{more:,} finds went further above the entry, and {less:,} went further below it' in ' '.join(T[1]['p']),True)
            sz=lambda v,s:(s if v>=.005 else '')+size(v); eq('space: averages',f"On average they went {sz(mean([r['hi'] for r in R]),'+')} U above and {sz(mean([r['lo'] for r in R]),'−')} U below the entry." in ' '.join(T[1]['p']),True)
        elif P['t']==5:
            m=[mean([up(x) for x in r['c']]) for r in R]; table('space of similar stocks: every find',T[0]['tables'][0],[['#','Find','Similar stocks','Their space above']]+[[f'{j+1:,}',link(k,r),str(len(r['c'])),pc(v)] for j,(r,v) in enumerate(zip(R,m))]+[[f'Average of {len(R):,} finds',pc(S['normal'])]]); eq('space of similar stocks: calculation',T[1]['calcs'],[f"{int(D(sum(100*v for v in m),0)):,}% ÷ {len(R):,} = {pc(S['normal'])}"])
        else:
            w=[]
            for q in('up','down'): x=X[q]; w+=[f"Finds|{x['n']:,} ÷ {len(R):,} = {pc(x['rate'])}",f"Similar stocks, other industries|{pc(x['normal'])}",f"Difference|{total(x['rate'],x['normal']).split(' = ')[1]} points"]
            a,b=total(S['rate'],S['normal']).split(' = ')[0].split(' − '); w+=[f'Finds|{a}',f'Similar stocks, other industries|{b}',f"Difference|{total(S['rate'],S['normal']).split(' = ')[1]} points"]; [eq('other industries: percentages',x,y) for x,y in zip(T[1]['lines'],w)]; eq('other industries: ranges',[p for p in T[1]['p'] if p.startswith(('Likely','Too few'))],[likely(X[q]) for q in('up','down','space')])
            table('other industries: average gaps',T[2]['tables'][0],[['','Fact','Average gap']]+[['',{'price':'Price','dollarVol':'Money traded a day','volatility':'Daily move','marketCap':'Company size'}[a],'unknown' if v is None else sg(v,2)] for a,v in X['gaps'].items()]); table('other industries: every find',T[3]['tables'][0],[['#','Find','Stocks, same / other industry','Strong up','Strong down']]+[[f'{j+1:,}',link(k,r),f"{r['same']} / {len(r['c'])}",*[str(sum(x['b']==y for x in r['c'])) for y in(1,-1)]] for j,r in enumerate(R)])
        continue
    r=R[P['j']]; T=P['sections']; w=1 if P['t'] in(1,5,6) else -1; l=sorted(r['c'],key=lambda x:(-abs(x['b']),-x['b'],-x['z'])); eq('one find: title',P['h1'],f"{r['s']} and {'stocks of other industries' if other else 'its similar stocks'}"); strong=next(s for s in T if s['h3'][:1]==['Strong moves']); why=next(s for s in T if s['h3'][:1]==['Why are they similar?'])
    eq('one find: its strong moves',[x['cells'] for x in strong['tables'][0][1:]],[[str(j+1),x['s'],sg(100*x['m'])+'%',pc(x['u']),ratio(x['z'],x['b']),word[x['b']]] for j,x in enumerate(l)]); s=sum(x['b']==w for x in l)
    if not other: eq('one find: its calculation',strong['calcs'],[f"Strong {'up' if w>0 else 'down'}: {s} ÷ {len(l)} = {pc(s/len(l),0)}"])
    space=next((s for s in T if s['h3'][:1]==['Space above the entry']),None)
    if space: eq('one find: space above',[x['cells'] for x in space['tables'][0][1:]],[['',x['s']+('|the find' if x is r else ''),('+' if x['hi']>=.005 else '')+size(x['hi'])+' U',('−' if x['lo']>=.005 else '')+size(x['lo'])+' U',pc(up(x))] for x in [r,*l]]); eq('one find: average space above',space['calcs'],[f"{len(l)} similar stocks: {pc(mean([up(x) for x in l]))} on average"])
    fact=[V['facts'].get(f"{x['s']}|{r['f']}") for x in [r,*l]]; eq('one find: facts',[x['cells'] for x in why['tables'][0][1:]],[['',x['s'],'$'+('–' if f[0] is None else D(f[0],2)),money(f[1]),'–' if f[2] is None else pc(f[2]),money(f[3])] for x,f in zip([r,*l],fact)])
B=Counter(x[0] for x in bad)
print(len(said),'pages,',sum(n.values()),'things on the screen compared,',len(bad),'different,',len(errors),'errors on the page')
for k in n:
    if B[k] or '-v' in sys.argv: print(f'{n[k]:7d} compared, {B[k]:4d} different  {k}')
if '-q' not in sys.argv: [print(x) for x in bad[:6]]
sys.exit(1 if bad or errors else 0)
