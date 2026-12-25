# Price research: works out every number on the report page again, from the raw files only, sharing no code
# with the tool: python3 recheck.py <folder> <finds.csv>, after `results.mjs <folder> report`. It covers the moves, U,
# the strong moves, the similar stocks and their facts, the finds left out, the percentages, the ranges and the results after costs.
import json,gzip,base64,re,sys,math,os,datetime as dt
from statistics import median
from zoneinfo import ZoneInfo
from collections import defaultdict,Counter
D,FINDS=sys.argv[1:3]; NY=ZoneInfo('America/New_York'); rd=lambda n:json.load(gzip.open(f'{D}/{n}.json.gz')); safe=lambda t:re.sub('[^A-Z0-9]',lambda m:'_%x'%ord(m[0]),t)
page=json.loads(gzip.decompress(base64.b64decode(re.search(r'id="data">([^<]*)<',open(D+'/report.html').read()).group(1))))
days=rd('want')['days']; I={d:i for i,d in enumerate(days)}; N=len(days); HALF={'2025-11-28','2025-12-24','2026-11-27','2026-12-24'}; cl=lambda d:780 if d in HALF else 960
sp=defaultdict(set)
for f in os.listdir(D+'/splits'):
    for t,d,a,b in rd('splits/'+f[:-8]): sp[t].add((d,a,b))
def fac(t,d):
    x=1
    for s,a,b in sp[t]:
        if s>d:x*=a/b
    return x
daily=[]
for d in days:
    x=rd('days/'+d); daily.append({t:(x['o'][i],x['h'][i],x['l'][i],x['c'][i],x['v'][i]) for i,t in enumerate(x['T']) if x['c'][i]>0 and x['v'][i]>0})
listed=set().union(*daily)
ticks={}
def bars(t):
    if t not in ticks:
        out=defaultdict(list)
        for f in rd('minutes/'+safe(t))['parts']:
            p=rd(f'parts/{safe(t)}/{f}')
            for k,m in enumerate(p['m']):
                w=dt.datetime.fromtimestamp(p['t0']/1000+m*60,NY); q=w.hour*60+w.minute; day=w.date().isoformat()
                if 570<=q<cl(day): out[day].append((q,p['o'][k],p['h'][k],p['l'][k],p['c'][k]))   # regular hours only
        ticks[t]=out
    return ticks[t]
# facts on the day before
def facts(t,i):
    b=daily[i].get(t)
    if not b: return None
    vol=[];r=[];last=None
    for j in range(i-20,i+1):
        x=daily[j].get(t); c=x[3]*fac(t,days[j]) if x else None
        if x and j>i-20: vol.append(x[3]*x[4])
        if c and last: r.append(math.log(c/last))
        last=c
    k=rd('details/'+safe(t)) if os.path.exists(f'{D}/details/{safe(t)}.json.gz') else {}; k=k if k.get('d') and not k.get('missing') else dict(d='9999',shares=None,sic=None); m=sum(r)/len(r) if r else 0; known=k['d']<=days[i]
    return dict(price=b[3],dollarVol=sum(vol)/len(vol) if len(vol)>=15 else None,volatility=math.sqrt(sum((x-m)**2 for x in r)/(len(r)-1)) if len(r)>=15 else None,marketCap=k['shares']/fac(t,k['d'])*fac(t,days[i])*b[3] if known and k['shares'] else None,sector=k['sic'][:2] if known and k['sic'] else None)
LIM=dict(price=1.6,dollarVol=2.5,volatility=1.4,marketCap=4)
def similar(t,i,picked,other=False):
    # returns (how many fit, the chosen ones); other = only stocks of other, known industries
    me=facts(t,i); names=[x[0] for x in rd('lists/'+days[i])['stocks']]
    if t not in names or not me or not (me['sector'] or other) or not all(me[k] for k in('price','dollarVol','volatility')): return 0,[]
    out=[]
    for u in names:
        if u==t or u in picked: continue
        f=facts(u,i)
        if not f or (not f['sector'] or f['sector']==me['sector'] if other else f['sector']!=me['sector']) or not all(f[k] for k in('price','dollarVol','volatility')): continue
        z=[];unk=0;good=True
        for k,l in LIM.items():
            if not me[k]: continue
            if not f[k]: unk+=1; continue
            q=abs(math.log(f[k]/me[k]))/math.log(l); good&=q<=1; z.append(q*q)
        if good: out.append((unk,math.sqrt(sum(z)/len(z)),u))
    out.sort(); return len(out),[u for *_,u in out[:5]] if len(out)>=3 else []
mad=lambda r:(lambda m:1.4826*median([abs(x-m) for x in r]))(median(r))
memoU={}; memoN={}   # memoN: how many past moves are behind each U
def ruler(t,i,m,h,intra):
    k=(t,i,m,h)
    if k in memoU:return memoU[k]
    r=[];B=bars(t)
    if intra:   # both prices are of the same day, so a split multiplies both and cancels out of the move
        for j in range(i):
            d=days[j];c=cl(d)
            if h!='close' and m+h>c: continue
            s=next((b for b in B[d] if m<=b[0]<=m+5),None)
            if not s: continue
            end=c if h=='close' else s[0]+h
            if end>c: continue
            r.append(math.log([b for b in B[d] if b[0]<end][-1][4]/s[1]))
        r=r[-120:]; need=60
    else:
        for j in range(max(0,i-252-h),i-h):
            s=next((b for b in B[days[j]] if m<=b[0]<m+5),None); e=daily[j+h].get(t)
            if s and e: r.append(math.log(e[3]*fac(t,days[j+h])/(s[1]*fac(t,days[j]))))
        need=120
    memoN[k]=len(r)
    u=(None,'baseline-insufficient') if len(r)<need else (mad(r),'ok') if mad(r)>0 else (None,'baseline-no-movement')
    memoU[k]=u; return u
def cost(p,dv): return 2*min(300,max(next(b for m,b in((5e8,3),(1e8,6),(2e7,15),(5e6,35),(1e6,80),(0,200)) if dv>=m) if dv is not None else 35,50/p))/1e4
def trade(side,p,path,U,c):
    s=1 if side=='up' else -1; tg=p*math.exp(1.5*s*U); st=p*math.exp(-s*U); risk=abs(p-st)/p; fin=None;how='time'
    for o,h,l,x in path:
        if s*(o-st)<=0: fin,how=o,'stop';break
        if s*(o-tg)>=0: fin,how=o,'target';break
        if (l<=st if s>0 else h>=st): fin,how=st,'stop';break
        if (h>=tg if s>0 else l<=tg): fin,how=tg,'target';break
    if fin is None: fin=path[-1][3]
    return (s*(fin-p)/p-c)/risk,how,risk
def look(t,i,m,h,intra,dv):
    """status, move, U, trades"""
    d=days[i];F=fac(t,d)
    if intra and h!='close' and m+h>cl(d): return ('day-too-short',)
    if not intra and i+h>=N: return ('unfinished',)
    after=[b for b in bars(t)[d] if b[0]>=m]
    if t not in listed: return ('not-on-an-exchange',)
    if t not in daily[i]: return ('not-traded-that-day',)
    if not after: return ('no-price-after-entry',)
    if after[0][0]-m>=5: return ('no-price-within-5-minutes',)
    p=after[0][1]; U,why=ruler(t,i,m,h,intra); T={}
    if intra:
        end=cl(d) if h=='close' else after[0][0]+h
        if end>cl(d): return ('horizon-incomplete',)
        path=[b[1:] for b in after if b[0]<end]; whole=lastok=True
    else:
        path=[b[1:] for b in after]; got=[daily[j].get(t) for j in range(i+1,i+h+1)]; whole=all(got); lastok=bool(got[-1])
        path+=[[v*fac(t,days[j])/F for v in daily[j][t][:4]] for j in range(i+1,i+h+1) if t in daily[j]]
    if U:
        for s in('up','down'):
            r,how,risk=trade(s,p,path,U,cost(p,dv)); T[s]=('open',(-1-cost(p,dv))/risk) if how=='time' and not lastok else ('ok',r)
    if not whole: return ('stopped-trading' if not any(t in daily[j] for j in range(i+h,N)) else 'no-trade-on-a-held-day',None,None,T)
    if not U: return (why,None,None,T)
    return ('ok',path[-1][3]/p-1,U,T)
# finds
CODE=dict(ma='ma-stack-breakout',gr='growth-pullback',pr='premarket-movers',vo='volume-surges',tr='trend-leaders'); seen={}
rows=[]
for l in open(FINDS).read().split('\n'):
    d,c,t,x=l.split(','); rows.append((x,d,CODE[c],t))
for x,d,s,t in sorted(rows):
    m=int(x[4:6])*60+int(x[6:8]); i=I[d]
    if m<570: e=(i,575)
    elif m+1<cl(d): e=(i,max(575,m+1))
    else: e=(i+1,575)
    seen.setdefault((s,t,e[0]),e[1])
finds=[(s,t,i,m) for (s,t,i),m in seen.items() if i<N]
pick=defaultdict(set)
for s,t,i,m in finds: pick[s,i].add(t)
fit={(s,t,i):similar(t,i-1,pick[s,i]) for s,t,i,m in finds}; sim={k:v[1] for k,v in fit.items()}; oth2={k:similar(k[1],k[2]-1,pick[k[0],k[2]],True)[1] for k in fit if not sim[k]}; f0={}
def dv(t,i):
    k=(t,i)
    if k not in f0: x=facts(t,i-1); f0[k]=x['dollarVol'] if x else None
    return f0[k]
def tq(q,df):
    # Student t by integrating its density, so no table and no shared code
    g=math.exp(math.lgamma((df+1)/2)-math.lgamma(df/2))/math.sqrt(df*math.pi); f=lambda a:g*math.cos(a)**(df-1)*math.sqrt(df)
    def cdf(t):
        a=math.atan(t/math.sqrt(df));n=2000;h=a/n;return .5+h/3*(f(0)+f(a)+4*sum(f(h*(2*k+1)) for k in range(n//2))+2*sum(f(h*2*k) for k in range(1,n//2)))
    lo,hi=0,2000
    for _ in range(60):
        mid=(lo+hi)/2
        if cdf(mid)<q: lo=mid
        else: hi=mid
    return lo
def rng(P,span):
    n=len(P); W=sum(p[1] for p in P); mean=sum(p[0]*p[1] for p in P)/W; ev=lambda k:(lambda c:sum(c.values())**2/sum(v*v for v in c.values()))(sum((Counter({p[k]:p[1]}) for p in P),Counter())); worth=min(ev(2),ev(3),ev(4))
    if worth<2: return None,None
    u=[p[1]*(p[0]-mean)/W for p in P]; T=len({p[2] for p in P}); ST=len({p[3] for p in P}|{p[4] for p in P}); tm=sum(u[a]*u[b] for a in range(n) for b in range(n) if P[a][2]==P[b][2]); sk=0;bo=0
    for a in range(n):
        for b in range(n):
            if {P[a][3],P[a][4]}&{P[b][3],P[b][4]}:
                sk+=u[a]*u[b]
                if P[a][2]==P[b][2]: bo+=u[a]*u[b]
    share=(1+sum(2*(1-j/span)**2 for j in range(1,span)))/span; tm=tm*T/(T-1)/share; sk=max(0,sk)*ST/(ST-1); g=defaultdict(float)
    for a in range(n): g[P[a][5]]+=u[a]
    v=max(tm+sk-max(0,bo),tm,sk,sum(x*x for x in g.values())); w=tq(.975,worth-1)*math.sqrt(v); return mean-w,mean+w
bad=[];n=Counter()
def eq(what,a,b,tol=1e-9):
    n[what.split('|')[0]]+=1
    if (a is None)!=(b is None) or (a is not None and (abs(a-b)>tol*max(1,abs(b)) if isinstance(a,(int,float)) else a!=b)): bad.append((what,a,b))
band=lambda x,U:(lambda z:1 if z>=1.5 else -1 if z<=-1.5 else 0)(math.log(1+x)/U)
for T in page['tracks']:
    for h in T['horizons']:
        intra=T['key']=='intraday'
        for c in page['cards'][str(h)]:
            R={(r['s'],r['d']):r for r in c['rows']}; L={(r['s'],r['d']):r for r in c['left']}; P=[];tr=defaultdict(list);mine=0
            for s,t,i,m in finds:
                if s!=c['key']: continue
                a=look(t,i,m,h,intra,dv(t,i)); key=(t,days[i]); tag=f'{s} {h} {key}'
                if len(a)>3:
                    for k in a[3]: tr[k].append(a[3][k])
                oth=[(u,look(u,i,m,h,intra,dv(u,i))) for u in sim[s,t,i]] if a[0] not in('unfinished','day-too-short') else []; good=[(u,x) for u,x in oth if x[0]=='ok']
                if a[0]!='ok' or len(good)<3:
                    eq('left out: reason|'+tag,L.get(key,{}).get('why'),a[0] if a[0]!='ok' else 'few-similar'); continue
                r=R.get(key); mine+=1
                if not r: bad.append(('row missing|'+tag,0,0)); continue
                eq('entry minute|'+tag,r['e'],m); eq('move|'+tag,r['m'],a[1],2e-5); eq('U|'+tag,r['u'],a[2],2e-5); want=120 if intra else 252; eq('past moves behind U|'+tag,(r['n'],r.get('q',0)),(memoN[t,i,m,h],int(memoN[t,i,m,h]<want*.9))); eq('strong|'+tag,r['b'],band(a[1],a[2])); eq('similar stocks chosen|'+tag,sorted(x['s'] for x in r['c']),sorted(u for u,_ in good))
                C={x['s']:x for x in r['c']}
                for u,x in good:
                    if u in C: eq('similar: move|'+tag+u,C[u]['m'],x[1],2e-5); eq('similar: U|'+tag+u,C[u]['u'],x[2],2e-5); eq('similar: strong|'+tag+u,C[u]['b'],band(x[1],x[2]))
                    P.append((t,i,u,band(a[1],a[2]),band(x[1],x[2]),1/len(good)))
                for u in [t]+[u for u,_ in good]:
                    f=facts(u,i-1); q=page['facts'].get(u+'|'+days[i-1])
                    if q is None: bad.append(('fact missing|'+u+days[i-1]+tag,0,0)); continue
                    for k,nm in enumerate(('price','dollarVol','volatility','marketCap')): eq('fact '+nm+'|'+u,q[k],f[nm],1e-3)
                    eq('fact sector|'+u,q[4],f['sector'])
            tag=f"{c['key']} {h}"; eq('counted|'+tag,c['compared'],mine); eq('counted + left out|'+tag,c['compared']+len(c['left']),sum(f[0]==c['key'] for f in finds))
            for k,b in(('up',1),('down',-1)):
                if mine:
                    ids={}
                    for p in P: ids.setdefault((p[0],p[1]),[p[3],[]])[1].append(p[4])
                    eq('percent finds|'+tag,c[k]['rate'],sum(v[0]==b for v in ids.values())/len(ids)); eq('percent similar|'+tag,c[k]['normal'],sum(sum(y==b for y in v[1])/len(v[1]) for v in ids.values())/len(ids))
                    sp_=1 if intra else h+1; lo,hi=rng([((p[3]==b)-(p[4]==b),p[5],p[1]//sp_,p[0],p[2],(p[0],p[1])) for p in P],sp_); eq('range low|'+tag+k,c[k]['low'],lo,1e-6); eq('range high|'+tag+k,c[k]['high'],hi,1e-6)
                ok=[x for q,x in tr[k] if q=='ok']; op=[x for q,x in tr[k] if q=='open']; eq('after costs|'+tag+k,c[k]['r'],sum(ok)/len(ok) if ok else None); eq('no known end|'+tag+k,c[k]['open'],len(op))
                if op and k=='up': eq('as total loss|'+tag,c[k]['lost'],(sum(ok)+sum(op))/(len(ok)+len(op)))
# the separate check with stocks of other industries: only finds the main comparison could not match
for T in page['tracks']:
    for h in T['horizons']:
        intra=T['key']=='intraday'
        for c in page['cards'][str(h)]:
            x=c.get('other') or dict(rows=[],compared=0); R={(r['s'],r['d']):r for r in x['rows']}; main={(r['s'],r['d']) for r in c['rows']}; P=[]; cnt=0; tag=f"{c['key']} {h}"
            eq('other industries: in both|'+tag,len(main&set(R)),0)
            for s,t,i,m in finds:
                if s!=c['key'] or not oth2.get((s,t,i)): continue
                a=look(t,i,m,h,intra,dv(t,i)); good=[(u,y) for u,y in ((u,look(u,i,m,h,intra,dv(u,i))) for u in oth2[s,t,i]) if y[0]=='ok'] if a[0]=='ok' else []
                if len(good)<3: continue
                cnt+=1; r=R.get((t,days[i]))
                if not r: bad.append(('other industries: row missing|'+tag+t,0,0)); continue
                eq('other industries: same-industry count|'+tag+t,r['same'],fit[s,t,i][0]); eq('other industries: stocks|'+tag+t,sorted(y['s'] for y in r['c']),sorted(u for u,_ in good)); C={y['s']:y for y in r['c']}; eq('other industries: strong|'+tag+t,r['b'],band(a[1],a[2]))
                for u,y in good:
                    if u in C: eq('other industries: move|'+tag+u,C[u]['m'],y[1],2e-5); eq('other industries: strong|'+tag+u,C[u]['b'],band(y[1],y[2]))
                    eq('other industries: industry|'+u,page['facts'][u+'|'+days[i-1]][4],facts(u,i-1)['sector']); P.append((t,i,u,band(a[1],a[2]),band(y[1],y[2]),1/len(good)))
            eq('other industries: counted|'+tag,x['compared'],cnt)
            for k,b in(('up',1),('down',-1)):
                if cnt and len(R)==cnt:
                    ids={}
                    for p in P: ids.setdefault((p[0],p[1]),[p[3],[]])[1].append(p[4])
                    eq('other industries: percent|'+tag,x[k]['rate'],sum(v[0]==b for v in ids.values())/cnt); eq('other industries: percent|'+tag+'s',x[k]['normal'],sum(sum(y==b for y in v[1])/len(v[1]) for v in ids.values())/cnt)
                    sp_=1 if intra else h+1; lo,hi=rng([((p[3]==b)-(p[4]==b),p[5],p[1]//sp_,p[0],p[2],(p[0],p[1])) for p in P],sp_); eq('other industries: range|'+tag+k,x[k]['low'],lo,1e-6); eq('other industries: range|'+tag+k+'h',x[k]['high'],hi,1e-6)
# the check of U itself: ordinary moves before the first list, at 09:35 and noon
first=min(rd('want')['lists']); E=I[first]; names=sorted({x for s,t,i,m in finds for x in [t]+sim[s,t,i]+oth2.get((s,t,i),[])})
assert len(names)<=600,'this part expects a market without sampling'
fulldays=N
N=E
for key,x in (page['ruler'] or {}).items():
    tk,h=key.split('|'); intra=tk=='intraday'; h=h if h=='close' else int(h); hist=60 if intra else 120
    for a in x['at']:
        c=Counter(); st=set(); m=a['minute']
        for t in names:
            k=0
            for i in range(hist+(not intra),E,10):
                use=intra or (i>=hist+h and k%math.ceil(h/10)==0); k+=1
                if not use or t not in set().union(*(daily[j].keys() for j in range(E))): continue
                y=look(t,i,m,h,intra,None)
                if y[0] not in('ok','baseline-insufficient','baseline-no-movement'): continue
                c['moves']+=1; st.add(t)
                if y[0]!='ok': c['noU']+=1; continue
                z=math.log(1+y[1])/y[2]; c['up']+=z>=1.5; c['down']+=z<=-1.5; c['far']+=abs(z)>=2; c['short']+=memoN[t,i,m,h]<(120 if intra else 252)*.9
        q=c['moves']-c['noU']; eq('check of U: moves|'+key,(a['moves'],a['noU'],a['stocks'],a['short']),(c['moves'],c['noU'],len(st),c['short']))
        for w in('up','down','far'): eq('check of U: share|'+key+w,a[w],c[w]/q if q else None)
N=fulldays
print('finds',len(finds),'reasons',dict(Counter(l['why'] for x in page['cards'].values() for c in x for l in c['left'])))
B=Counter(x[0].split('|')[0] for x in bad)
for k,v in n.items(): print(f'{v:7d} compared, {B[k]:5d} different  {k}')
print(len(bad),'differences'); [print(x) for x in bad[:12]]
