# Price research: works out every number on the report page again, from the raw files only, sharing no code
# with the tool: python3 recheck.py <folder> <finds.csv>, after `results.mjs <folder> report`. Needs numpy.
# It covers the finds and when they could be bought, the similar stocks and their facts, U, the moves, the highest and
# lowest points, the finds left out, every percentage and range, the space above the entry, holding to the end after
# costs, what the screeners look for (volume, trend, pullback, earnings), the check of U, and the words on the cards
# (labels, reasons, which side wins). Not covered: the borrowing of shorts, because there are no records of it.
import base64,gzip,json,math,multiprocessing,os,re,sys,datetime as dt
from collections import Counter,defaultdict
from zoneinfo import ZoneInfo
import numpy as np

# ---- the arithmetic
TS=np.linspace(-4.5,4.5,601); AT=1/(1+np.exp(-math.pi*np.sinh(TS))); WE=math.pi*np.cosh(TS)*AT*(1-AT)*(TS[1]-TS[0])      # tanh-sinh points: exact also where the density ends steeply
def tail(t,df):
    # Student's t: the chance of more than t, by integrating its density. No table and no shared code
    b=math.pi/2-math.atan(t/math.sqrt(df)); return math.exp(math.lgamma((df+1)/2)-math.lgamma(df/2))/math.sqrt(math.pi)*b*float((np.sin(b*AT)**(df-1)*WE).sum())
def tq(q,df):
    lo,hi=0,2000
    for _ in range(60):
        mid=(lo+hi)/2
        if tail(mid,df)>q: lo=mid
        else: hi=mid
    return lo
def rng(P,span,slow=False):
    """P: (x, weight, stretch of time, find, control or None, id) -> average, low, high, chance of luck, worth"""
    if not P: return None,None,None,None,0
    W=sum(p[1] for p in P); mean=sum(p[0]*p[1] for p in P)/W
    def even(k):
        c=defaultdict(float)
        for p in P: c[p[k]]+=p[1]
        return sum(c.values())**2/sum(v*v for v in c.values())
    pair=P[0][4] is not None; worth=min(even(2),even(3),even(4) if pair else math.inf)
    if worth<2-1e-12: return mean,None,None,None,worth
    u=[p[1]*(p[0]-mean)/W for p in P]; T=len({p[2] for p in P}); ST=len({p[3] for p in P}|({p[4] for p in P} if pair else set()))
    if slow:   # every pair of rows, one by one
        n=len(P); own=[{p[3],p[4]} if pair else {p[3]} for p in P]; tm=sum(u[a]*u[b] for a in range(n) for b in range(n) if P[a][2]==P[b][2]); sk=bo=0
        for a in range(n):
            for b in range(n):
                if own[a]&own[b]:
                    sk+=u[a]*u[b]
                    if P[a][2]==P[b][2]: bo+=u[a]*u[b]
    else:      # the same sums, by groups: rows that share two stocks were counted twice, once is taken back
        g=[defaultdict(float) for _ in range(5)]
        for p,x in zip(P,u):
            g[0][p[2]]+=x
            for s in {p[3],p[4]} if pair else {p[3]}: g[1][s]+=x; g[3][p[2],s]+=x
            if pair: k=frozenset((p[3],p[4])); g[2][k]+=x; g[4][p[2],k]+=x
        q=[sum(v*v for v in x.values()) for x in g]; tm=q[0]; sk=q[1]-q[2]; bo=q[3]-q[4]
    share=(1+sum(2*(1-j/span)**2 for j in range(1,span)))/span; tm=tm*(T/(T-1) if T>1 else 1)/share; sk=max(0,sk)*(ST/(ST-1) if ST>1 else 1); one=defaultdict(float)
    for p,x in zip(P,u): one[p[5]]+=x
    se=math.sqrt(max(tm+sk-max(0,bo),tm,sk,sum(x*x for x in one.values()))); w=tq(.025,worth-1)*se
    return mean,mean-w,mean+w,(2*tail(abs(mean)/se,worth-1) if se>0 else 1 if mean==0 else None),worth
def luck(ps):
    """many questions at once (Benjamini and Hochberg): a question without an answer was still asked"""
    live=sorted((p,k) for k,p in enumerate(ps) if p is not None); out=[None]*len(ps); low=1
    for r in range(len(live),0,-1): p,k=live[r-1]; low=min(low,p*len(ps)/r); out[k]=low
    return out
LIMIT=dict(price=1.6,dollarVol=2.5,volatility=1.4,marketCap=4)
def alike(pairs):
    """pairs: (the find's facts, its similar stocks' facts) -> average gaps in standard deviations, and one word"""
    gaps={};known={}
    for k in LIMIT:
        d=[]
        for f,l in pairs:
            y=[math.log(x[k]) for x in l if x[k]]
            if f[k] and y: d.append((math.log(f[k]),sum(y)/len(y)))
        known[k]=len(d)/max(1,len(pairs)); gaps[k]=None
        if len(d)>1:
            m=sum(x for x,_ in d)/len(d); s=math.sqrt(sum((x-m)**2 for x,_ in d)/(len(d)-1)); gaps[k]=(m-sum(y for _,y in d)/len(d))/s if s else 0
    w=max((abs(g) for g in gaps.values() if g is not None),default=None)
    return gaps,'unknown' if w is None else 'poor' if w>.25 else 'unknown' if min(known[k] for k in('price','dollarVol','volatility'))<.8 else 'good' if w<=.1 else 'fair'
LEAST=.05-1e-12      # at least 5 points: exactly 5 counts, whatever the last digit of the sum
def weaker(L,N):
    """the chance of luck behind strong moves and direction together: that of the less certain one. Luck to this side only is half of luck to either side"""
    return None if L[3] is None or N[3] is None else max(L[3],N[3]/2) if N[0]>0 else 1
def judge(q):
    """one question: buying or short selling, one holding time -> the answer and its reasons"""
    L,N,H=q['lift'],q['lean'],q['hold']; m=LEAST
    few=[w for w,bad in(('few-finds',q['done']<100),('few-days',q['days']<30),('few-stocks',q['stocks']<30),('few-separate-periods',q['periods']<10),('too-much-repeated-evidence',L[4]<10-1e-12),('missing-outcomes',not q['all'] or q['done']/q['all']<.9),
        ('few-controls',not q['done'] or q['matched']/q['done']<.8),('controls-not-alike',q['alike']=='poor'),('feature-matched-away',q['same'])) if bad]
    if few or L[1] is None: return 'insufficient',few or ['few-separate-periods']
    safe=lambda x:x is not None and x<=.05; sure=safe(q['luck'])
    if L[2]<0 and L[0]<=-m and sure: return 'unfavorable',['fewer-strong-moves-than-similar-stocks']
    if L[2]<.05: return 'none',['no-material-advantage-over-similar-stocks']
    if not(L[1]>0 and L[0]>=m and sure): return 'insufficient',['too-uncertain']
    if N[2]<.05: return 'none',['no-direction']
    if not(N[1]>0 and N[0]>=m and safe(q['both'])): return 'insufficient',['direction-uncertain']
    if H[2] is not None and H[2]<=0: return 'none',['holding-loses']
    if H[0] is None or H[0]<=0: return 'insufficient',['holding-earns-nothing']
    return 'preliminary',None
def word(key,missing,open_,worst,fair):
    if missing>.1: return 'Not testable with current coverage'
    if key=='preliminary': return 'Promising' if fair and not(open_ and not(worst is not None and worst>0)) else 'Insufficient data'
    return 'Insufficient data' if key=='insufficient' else 'No demonstrated advantage'
def winner(N): return None if N[1] is None else 1 if N[1]>0 and N[0]>=LEAST else -1 if N[2]<0 and N[0]<=-LEAST else 0
def headline(side,up,down):
    if side is None: return 'Too early to say'
    if side: return ('' if (up if side>0 else down) else 'the ')+(f"more strong moves {'up' if side>0 else 'down'}, and the " if (up if side>0 else down) else '')+f"{'up' if side>0 else 'down'} side wins"+('' if (up if side>0 else down) else ', but without more strong moves')
    return 'big moves both ways, but no side wins' if up and down else f"more strong moves {'up' if up else 'down'}, but no side clearly wins" if up or down else 'No clear difference'
share=lambda up,dn: up/(up+dn) if up+dn>0 else .5
band=lambda x,U:(lambda z:1 if z>=1.5 else -1 if z<=-1.5 else 0)(math.log(1+x)/U)

# ---- the raw files
D,FINDS,CPU=(sys.argv+[None]*4)[1:4]; NY=ZoneInfo('America/New_York'); rd=lambda n:json.load(gzip.open(f'{D}/{n}.json.gz')); safe=lambda t:re.sub('[^A-Z0-9]',lambda m:'_%x'%ord(m[0]),t)
HALF={'2025-11-28','2025-12-24','2026-11-27','2026-12-24'}; cl=lambda d:780 if d in HALF else 960
def load():
    """every day file as tables: [day, stock]; a stock that did not trade is empty"""
    global days,I,N,CL,MID,names,col,PX,FAC,splits,listed,want
    want=rd('want'); days=want['days']; I={d:i for i,d in enumerate(days)}; N=len(days); CL=np.array([cl(d) for d in days]); MID=np.array([int(dt.datetime.fromisoformat(d).replace(tzinfo=NY).timestamp())//60 for d in days])
    raw=[rd('days/'+d) for d in days]; names=sorted({t for x in raw for t in x['T']}); col={t:k for k,t in enumerate(names)}; PX=np.full((5,N,len(names)),np.nan)
    for i,x in enumerate(raw):
        k=np.array([col[t] for t in x['T']],int); q=np.array([x[f] for f in 'ohlcv'],float); on=(q[3]>0)&(q[4]>0); PX[:,i,k[on]]=q[:,on]
    splits=defaultdict(set); f=sorted(os.listdir(D+'/splits'))[-1]
    for t,d,a,b in rd('splits/'+f[:-8]): splits[t].add((d,a,b))
    FAC=np.ones((N,len(names)))
    for t,l in splits.items():
        if t in col:
            for i,d in enumerate(days): FAC[i,col[t]]=fac(t,d)
    listed=(~np.isnan(PX[3])).any(0)
def fac(t,d):
    x=1
    for s,a,b in splits.get(t,()):
        if s>d: x*=a/b
    return x
FACTS={}
def table(i):
    """the facts of every stock on day i, from that day and the 20 before it"""
    if i in FACTS: return FACTS[i]
    c=PX[3,i-20:i+1]*FAC[i-20:i+1]; money=PX[3,i-19:i+1]*PX[4,i-19:i+1]; n=(~np.isnan(money)).sum(0); r=np.log(c[1:]/c[:-1]); k=(~np.isnan(r)).sum(0)
    with np.errstate(all='ignore'):
        dv=np.where(n>=15,np.nansum(money,0)/n,np.nan); mean=np.nansum(r,0)/k; vol=np.where(k>=15,np.sqrt(np.nansum((r-mean)**2,0)/(k-1)),np.nan)
    cap=np.full(len(names),np.nan); ind=np.full(len(names),'',object); d=days[i]
    for t,x in COMPANY.items():
        if t in col and x['d']<=d:
            j=col[t]; ind[j]=(x.get('sic') or '')[:2]
            if x.get('shares'): cap[j]=x['shares']/fac(t,x['d'])*FAC[i,j]*PX[3,i,j]
    FACTS[i]=dict(price=PX[3,i],dollarVol=dv,volatility=np.where(vol>0,vol,np.nan),marketCap=cap,sector=ind); return FACTS[i]
def facts(t,i):
    if t not in col or np.isnan(PX[3,i,col[t]]): return None
    x=table(i); j=col[t]; return {k:(None if v[j]!=v[j] or v[j]=='' else v[j] if k=='sector' else float(v[j])) for k,v in x.items()}
LISTS={}
def similar(t,i,picked):
    """(how many of its own industry fit, those chosen), and those chosen of other industries"""
    if i not in LISTS: LISTS[i]={x[0] for x in rd('lists/'+days[i])['stocks']}
    me=facts(t,i)
    if t not in LISTS[i] or not me or not all(me[k] for k in('price','dollarVol','volatility')): return (0,[]),[]
    x=table(i); on=np.zeros(len(names),bool); on[[col[u] for u in LISTS[i] if u in col and u not in picked and u!=t]]=True; on&=~np.isnan(PX[3,i]); far=np.zeros(len(names)); used=np.zeros(len(names)); unknown=np.zeros(len(names))
    for k,l in LIMIT.items():
        if not me[k]: continue
        gone=np.isnan(x[k]); q=np.abs(np.log(np.where(gone,me[k],x[k])/me[k]))/math.log(l); on&=q<=1
        if k!='marketCap': on&=~gone
        far+=np.where(gone,0,q*q); used+=~gone; unknown+=gone
    def pick(ok):
        k=np.flatnonzero(on&ok); k=k[np.lexsort((k,np.sqrt(far[k]/used[k]),unknown[k]))]; return len(k),[names[j] for j in k[:5]] if len(k)>=3 else []      # stocks stand in alphabetical order
    known=x['sector']!=''; return pick(known&(x['sector']==me['sector'])) if me['sector'] else (0,[]),pick(known&(x['sector']!=(me['sector'] or '')))[1]

# ---- one stock: what it did after every moment it is needed for
HOURS=dict(swing=(1,5,10,20),intraday=(15,30,60,120,'close'))
def cost(p,dv): return 2*min(300,max(next(b for m,b in((5e8,3),(1e8,6),(2e7,15),(5e6,35),(1e6,80),(0,200)) if dv>=m) if dv is not None else 35,50/p))/1e4
def minutes(t):
    """its minutes in regular hours on days it traded on an exchange, where every day begins and ends among them, and every day's highest and lowest price as far as minutes or close show it"""
    p=[x for x in (rd(f'parts/{safe(t)}/{f}') for f in rd('minutes/'+safe(t))['parts']) if x['m']]; T=np.concatenate([x['t0']//60000+np.array(x['m'],np.int64) for x in p]) if p else np.zeros(0,np.int64); q=[np.concatenate([np.array(x[f],float) for x in p]) if p else np.zeros(0) for f in 'ohlcv']
    k=np.searchsorted(MID,T,'right')-1; m=T-MID[np.maximum(k,0)]; on=(k>=0)&(m<CL[np.maximum(k,0)])&(q[4]>0)&(q[0]>0) if len(T) else np.zeros(0,bool); c=col.get(t); on&=~np.isnan(PX[3,np.maximum(k,0),c]) if c is not None else False
    early=on&(m<570)&(m>=0); on&=m>=570; early=(T[early],q[4][early]); T=T[on]; q=[x[on] for x in q]; a=np.searchsorted(T,MID); z=np.searchsorted(T,MID+1440); top=low=None
    if c is not None:
        top=PX[1,:,c].copy(); low=PX[2,:,c].copy()
        for i in np.flatnonzero(z>a): top[i]=min(top[i],max(PX[3,i,c],q[1][a[i]:z[i]].max())); low[i]=max(low[i],min(PX[3,i,c],q[2][a[i]:z[i]].min()))
    return T,q,z,top,low,early
def past(t,B,i,m,h,intra,memo):
    """U from the moves of the same length that began at the same minute on earlier days"""
    T,(O,H_,L_,C,_),*_=B; key=(m,intra)
    if key not in memo:
        at=np.searchsorted(T,MID+m); ok=at<len(T); s=T[np.minimum(at,max(0,len(T)-1))]-MID if len(T) else np.zeros(N); memo[key]=(at,ok&(s<CL)&((s<=m+5) if intra else (s<m+5)),s)
    at,ok,s=memo[key]
    if intra:   # both prices are of the same day, so a split cancels out
        j=np.arange(i); end=CL[:i] if h=='close' else s[:i]+h; use=ok[:i]&(end<=CL[:i])&(True if h=='close' else m+h<=CL[:i]); j=j[use]; last=np.searchsorted(T,MID[j]+end[use])-1; r=np.log(C[last]/O[at[j]])[-120:]; least=60
    else:
        j=np.arange(max(0,i-252-h),max(0,i-h)); j=j[ok[j]]; k=col.get(t); e=PX[3,j+h,k]*FAC[j+h,k] if k is not None else np.full(len(j),np.nan); use=~np.isnan(e); j=j[use]; r=np.log(e[use]/(O[at[j]]*FAC[j,k])) if k is not None else np.zeros(0); least=120
    if len(r)<least: return None,len(r),'baseline-insufficient'
    u=1.4826*float(np.median(np.abs(r-np.median(r)))); return (u,len(r),'ok') if u>0 else (None,len(r),'baseline-no-movement')
def look(t,B,i,m,h,intra,dv,memo,until):
    """(status, move, U, past moves, highest, lowest, bought, sold short); the last two: ('ok', result) or ('open', as a total loss)"""
    d=days[i]
    if intra and h!='close' and m+h>CL[i]: return ('day-too-short',)
    if not intra and i+h>=until: return ('unfinished',)
    T,(O,H_,L_,C,_),ends,top,low,_=B; k=col.get(t)
    if k is None or not listed[k]: return ('not-on-an-exchange',)
    if np.isnan(PX[3,i,k]): return ('not-traded-that-day',)
    a=int(np.searchsorted(T,MID[i]+m)); z=int(ends[i])
    if a>=z: return ('no-price-after-entry',)
    s=int(T[a]-MID[i])
    if s-m>=5: return ('no-price-within-5-minutes',)
    p=float(O[a]); U,n,why=past(t,B,i,m,h,intra,memo); whole=known=True
    if intra:
        end=int(CL[i]) if h=='close' else s+h
        if end>CL[i]: return ('horizon-incomplete',)
        z=int(np.searchsorted(T,MID[i]+end)); hi,lo,fin=H_[a:z].max(),L_[a:z].min(),C[z-1]
    else:
        q=np.array([top[i+1:i+h+1],low[i+1:i+h+1],PX[3,i+1:i+h+1,k]])*FAC[i+1:i+h+1,k]/FAC[i,k]; on=~np.isnan(q[2]); whole=bool(on.all()); known=bool(on[-1]); fin=PX[3,i,k]      # the entry day ends with its official close
        hi,lo=max(H_[a:z].max(),fin,q[0][on].max(initial=0)),min(L_[a:z].min(),fin,q[1][on].min(initial=1e99)); fin=q[2][on][-1] if on.any() else fin
    c=cost(p,dv); g=float(fin)/p-1; up=('ok',g-c) if known else ('open',-1-c); dn=('ok',-g-c) if known else ('open',None)
    if not whole: return ('no-trade-on-a-held-day' if (~np.isnan(PX[3,i+h:,k])).any() else 'stopped-trading',None,None,n,None,None,up,dn)
    if not U: return (why,None,None,n,None,None,up,dn)
    return ('ok',g,U,n,max(0,math.log(hi/p))/U,max(0,-math.log(lo/p))/U,up,dn)
# ---- what the screeners look for, at the moment a stock was seen, from bars that had ended by then. Before the open the day's own figures are those of the session before
SIGNALS={'trend-leaders':(('trend','relativeVolume'),('trendNow','volumeNow')),'premarket-movers':(('premarketVolume',),('relativeVolume',)),'volume-surges':(('relativeVolume',),()),'ma-stack-breakout':(('monthHigh','stackNow'),()),'growth-pullback':(('earningsGrowth','pullback'),('sixMonths',))}      # (the idea itself, supporting rules)
def plain(x,n): return sum(x[-n:])/n if len(x)>=n else None
def smooth(x,n):
    if len(x)<3*n: return None
    y=sum(x[:n])/n
    for v in x[n:]: y+=(v-y)*2/(n+1)
    return y
def every(*pairs):      # each pair: (is this, at least | above, this)
    return None if any(a is None or b is None for a,_,b in pairs) else int(all(a>=b if w=='at least' else a>b for a,w,b in pairs))
def signals(t,B,day,m,eps):
    T,(_,H_,L_,C,V),ends,top,_,(ET,EV)=B; j=col.get(t); i=next((k for k in range(N) if days[k]>=day),N); here=i<N and days[i]==day; live=here and m>=570; k=i if live else i-1
    if j is None or k<130: return {}
    begin=np.searchsorted(T,MID); f=FAC[:,j]; until=int(MID[k]+m) if live else 1<<40      # a bar of 10:04 has ended at 10:05
    def part(d,stop=1<<40): a,z=int(begin[d]),int(ends[d]); return a,min(z,int(np.searchsorted(T,stop))) if stop<1<<40 else z
    a,z=part(k,until)
    if z<=a: return {}
    price=C[z-1]*f[k]; vol=V[a:z].sum()/f[k]; whole=[];same=[]
    for d in range(k-10,k):
        x,y=part(d); whole.append(V[x:y].sum()/f[d]); x,y=part(d,int(MID[d]+m) if live else 1<<40); same.append(V[x:max(x,y)].sum()/f[d])
    def average(first):      # price paid on average since session `first`, every minute at the middle of its highest, lowest and last price
        p=v=0
        for d in range(first,k+1):
            x,y=(a,z) if d==k else part(d); w=V[x:y]/f[d]; p+=float((w*(H_[x:y]+L_[x:y]+C[x:y])/3).sum()*f[d]); v+=float(w.sum())
        return p/v if v>0 else None
    closes=[]; d=k      # whole sessions back until there are 400 minutes
    while d>=0 and len(closes)<400: x,y=(a,z) if d==k else part(d); closes=list(C[x:y]*f[d])+closes; d-=1
    five=closes[::-1][::5][:75][::-1]; past=PX[3,:k,j]*f[:k]; day_=[x for x in past[-126:] if x==x]+[price]; high=[x for x in top[k-21:k]*f[k-21:k] if x==x]; date=dt.date.fromisoformat
    week=min(d for d in range(k-6,k+1) if date(days[d]).isocalendar()[:2]==date(days[k]).isocalendar()[:2]); month=min(d for d in range(k-25,k+1) if days[d][:7]==days[k][:7]); v=average(k); half=past[k-126]
    return dict(relativeVolume=vol/(sum(whole)/10) if sum(whole)>0 else None,volumeNow=vol/(sum(same)/10) if sum(same)>0 else None,premarketVolume=float(EV[(ET>=MID[i])&(ET+1<=MID[i]+m)].sum()) if here else None,
        monthHigh=int(price>=max(high)) if len(high)>=15 else None,stackNow=every((plain(closes,5),'above',smooth(closes,9)),(smooth(closes,9),'above',smooth(closes,13)),(smooth(closes,13),'above',smooth(closes,20))),
        trend=every((price,'at least',plain(day_,5)),(price,'at least',v),(price,'above',average(week)),(price,'above',average(month))),trendNow=every((smooth(closes,50),'above',smooth(closes,120)),(price,'at least',smooth(closes,50)),(v,'at least',plain(five,75))),
        pullback=every((smooth(day_,20),'at least',price),(price,'at least',plain(day_,50))),sixMonths=price/half-1 if half==half else None,earningsGrowth=grown(eps,day) if eps is not None else None)
def grown(filed,day):
    """earnings per share up 25% or more, in the last quarter and in the last year, as far as anyone could know that day"""
    date=dt.date.fromisoformat; gap=lambda a,b:abs((date(a)-date(b)).days); K={}
    for x in sorted((x for x in filed if x.get('start') and x['filed']<day and isinstance(x['val'],(int,float))),key=lambda x:x['filed']): K[x['start'],x['end']]=x['val']      # the last word on every period
    of=lambda lo,hi:{k:v for k,v in K.items() if lo<gap(k[1],k[0])<hi}; Q,Y,M=of(75,105),of(345,385),of(255,290); told=set(Q)
    for (s,e),v in Y.items():      # the fourth quarter is only told inside the year
        if not any(gap(x[1],e)<=10 for x in told):
            m=next((k for k in M if gap(k[0],s)<=10),None)
            if m: Q[m[1],e]=v-M[m]; told.add((m[1],e))
    def up(S):
        if not S: return None
        now=max(S,key=lambda k:k[1]); then=next((k for k in S if gap(k[1],str(date(now[1])-dt.timedelta(365)))<=20),None)
        return None if then is None or S[then]==0 or gap(day,now[1])>=500 else 100*(S[now]-S[then])/abs(S[then])
    q,y=up(Q),up(Y); return None if q is None or y is None else int(q>=25 and y>=25)
def work(job):
    t,moments,ordinary,seen,cik=job; B=minutes(t); memo={}; out={}; first=I[min(want['lists'])]; eps=rd('eps/'+cik) if cik and os.path.exists(f'{D}/eps/{cik}.json.gz') else None; sig={x:signals(t,B,*x,eps) for x in seen}
    for i,m in moments:
        x=facts(t,i-1); dv=x['dollarVol'] if x else None
        for track,l in HOURS.items():
            for h in l: out[i,m,h]=look(t,B,i,m,h,track=='intraday',dv,memo,N)
    tally={}
    if ordinary:      # the check of U: moves before the first list, never overlapping
        for track,l in HOURS.items():
            for h in l:
                for m in(575,720):
                    c=Counter(); k=0
                    for i in range(60 if track=='intraday' else 121,first,10):
                        use=track=='intraday' or (i>=120+h and k%math.ceil(h/10)==0); k+=1
                        if not use: continue
                        y=look(t,B,i,m,h,track=='intraday',None,memo,first)
                        if y[0] not in('ok','baseline-insufficient','baseline-no-movement'): continue
                        c['moves']+=1
                        if y[0]!='ok': c['noU']+=1; continue
                        z=math.log(1+y[1])/y[2]; c['up']+=z>=1.5; c['down']+=z<=-1.5; c['far']+=abs(z)>=2; c['short']+=y[3]<(120 if track=='intraday' else 252)*.9
                    if c: tally[f'{track}|{h}',m]=c
    return t,out,tally,sig

# ---- the finds, and when each could be bought: the first sighting of a stock by a screener on a day
CODE=dict(ma='ma-stack-breakout',gr='growth-pullback',pr='premarket-movers',vo='volume-surges',tr='trend-leaders')
SEEN={}      # (screener, stock, entry day) -> the day and minute of the first sighting
def finds_():
    seen={}; rows=[]
    for l in open(FINDS).read().strip().split('\n'):
        d,c,t,x=l.split(','); t=re.sub(r'/P([A-Z]?)$',r'p\1',t); t=re.sub(r'/(WS|W)$','.WS',t); t=re.sub(r'/U$','.U',t).replace('/','.'); rows.append((x,d,CODE[c],t))
    for x,d,s,t in sorted(rows):
        m=int(x[4:6])*60+int(x[6:8]); day=f'2026-{x[:2]}-{x[2:4]}'; i=next((k for k in range(N) if days[k]>=day),N)
        if i<N and days[i]==day and m>=570: e=(i,max(575,m+1)) if m+1<CL[i] else (i+1,575)
        else: e=(i,575)
        seen.setdefault((s,t,e[0]),e[1]); SEEN.setdefault((s,t,e[0]),(day,m))
    return [(s,t,i,m) for (s,t,i),m in seen.items() if i<N]

def main():
    global COMPANY
    load(); page=json.loads(gzip.decompress(base64.b64decode(re.search(r'id="data">([^<]*)<',open(D+'/report.html').read()).group(1)))); told={(r['screener'],r['horizon']):r for r in rd('report')['rows']}
    COMPANY={x['t']:x for x in (rd('details/'+f[:-8]) for f in os.listdir(D+'/details')) if not x.get('missing') and x.get('d')}
    finds=finds_(); pick=defaultdict(set)
    for s,t,i,m in finds: pick[s,i].add(t)
    fit={(s,t,i):similar(t,i-1,pick[s,i]) for s,t,i,m in finds}; own={k:v[0][1] for k,v in fit.items()}; others={k:[] if v[0][1] else v[1] for k,v in fit.items()}; need=defaultdict(set); when=defaultdict(set); SIG={}; number={x[0]:(x+[None]*4)[3] for x in rd('lists/'+max(want['lists']))['stocks']}
    for s,t,i,m in finds:
        for u in [t]+own[s,t,i]+others[s,t,i]: need[u].add((i,m)); when[u].add(SEEN[s,t,i])
    ask={u for s,t,i,m in finds if s=='growth-pullback' for u in [t]+own[s,t,i]+others[s,t,i]}; cik=lambda t:((COMPANY.get(t) or {}).get('cik') or number.get(t)) if t in ask else None
    names_=sorted(need); step=max(1,len(names_)/600); sample={names_[int(k*step)] for k in range(min(600,len(names_)))}; MOVE={}; tally=defaultdict(Counter); held=Counter()
    with multiprocessing.get_context('fork').Pool(int(CPU or 4)) as pool:
        for t,out,c,sig in pool.imap_unordered(work,[(t,sorted(need[t]),t in sample,sorted(when[t]),cik(t)) for t in sorted(names_,key=lambda t:-len(need[t]))],4):
            for k,v in sig.items(): SIG[(t,*k)]=v
            for k,v in out.items(): MOVE[(t,*k)]=v
            for k,v in c.items(): tally[k]+=v; held[k]+=1
    bad=[];n=Counter()
    def eq(what,a,b,tol=1e-9,digits=None):
        """digits: the page shows so many digits of a number, and they must be the right ones, correctly rounded"""
        n[what.split('|')[0]]+=1; room=tol*max(1,abs(b)) if digits is None and isinstance(b,(int,float)) else .50001*10**(math.floor(math.log10(abs(b)))-digits+1) if digits and b else 1e-12
        if (a is None)!=(b is None) or (a is not None and (abs(a-b)>room if isinstance(a,(int,float)) and not isinstance(a,bool) else a!=b)): bad.append((what,a,b))
    # every row of the page against the raw files; returns the pairs behind the percentages
    def rows(card,chosen,h,intra,tag,q):
        R={(r['s'],r['d']):r for r in card['rows']}; L={(r['s'],r['d']):r for r in card.get('left',[])}; P=[]; every=[]; pairs=[]
        for s,t,i,m in finds:
            if s!=q or not chosen.get((s,t,i)) and 'left' not in card: continue
            a=MOVE[t,i,m,h]; key=(t,days[i]); due=a[0] not in('unfinished','day-too-short'); good=[(u,x) for u,x in ((u,MOVE[u,i,m,h]) for u in chosen[s,t,i]) if x[0]=='ok'] if due else []
            if due: every.append((t,i,a))
            if a[0]!='ok' or len(good)<3:
                if 'left' in card:
                    eq('left out: reason|'+tag,L.get(key,{}).get('why'),a[0] if a[0]!='ok' else 'few-similar')
                    if a[0]=='ok': eq('left out: similar stocks of its own and of other industries|'+tag,(L[key]['same'],L[key]['others']),(fit[s,t,i][0][0],len(others[s,t,i])))
                continue
            r=R.get(key)
            if not r: bad.append(('row missing|'+tag+t,0,0)); continue
            eq('entry minute|'+tag,r['e'],m); C={x['s']:x for x in r['c']}; eq('similar stocks chosen|'+tag,sorted(C),sorted(u for u,_ in good)); full=120 if intra else 252
            if 'same' in r: eq('other industries: how many of its own|'+tag+t,r['same'],fit[s,t,i][0][0])
            for u,x,y in [(t,a,r)]+[(u,x,C.get(u)) for u,x in good]:
                if not y: continue
                w='' if u==t else 'similar stocks: '; eq(w+'move|'+tag+t+u,y['m'],x[1],digits=5); eq(w+'U|'+tag+t+u,y['u'],x[2],digits=5); eq(w+'move ÷ U|'+tag+t+u,y['z'],math.log(1+x[1])/x[2],digits=6); eq(w+'strong or not|'+tag+t+u,y['b'],band(x[1],x[2])); eq(w+'past moves behind U|'+tag+t+u,(y['n'],y.get('q',0)),(x[3],int(x[3]<full*.9)))
                eq(w+'highest point|'+tag+t+u,y['hi'],x[4],digits=5); eq(w+'lowest point|'+tag+t+u,y['lo'],x[5],digits=5)
                f=facts(u,i-1); g=page['facts'].get(u+'|'+days[i-1])
                if g is None: bad.append(('fact missing|'+u+days[i-1]+tag,0,0)); continue
                for k,nm in enumerate(('price','dollarVol','volatility','marketCap')): eq('fact: '+nm+'|'+u,g[k],f[nm],digits=(6,4,4,4)[k])
                eq('fact: industry|'+u,g[4],f['sector'])
            pairs.append((facts(t,i-1),[facts(u,i-1) for u,_ in good]))
            for u,x in good: P.append((t,i,u,a,x,1/len(good)))
        eq('finds counted|'+tag,card['compared'],len(pairs)); return P,every,pairs
    def numbers(P,span,tag):
        """rate, normal and range of strong up, strong down and the space above the entry"""
        out={}
        for k,f in (('up',lambda x:float(band(x[1],x[2])==1)),('down',lambda x:float(band(x[1],x[2])==-1)),('space',lambda x:share(x[4],x[5]))):
            v={p[:3]:(f(p[3]),f(p[4])) for p in P}; ids=defaultdict(list)
            for p in P: ids[p[:2]].append(v[p[:3]])
            a=[(v[p[:3]][0]-v[p[:3]][1],p[5],p[1]//span,p[0],p[2],p[:2]) for p in P]; r=rng(a,span); out[k]=(sum(l[0][0] for l in ids.values())/len(ids) if ids else None,sum(sum(y for _,y in l)/len(l) for l in ids.values())/len(ids) if ids else None,r)
            if 0<len(a)<=250 and r[1] is not None:
                s=rng(a,span,True); eq('range worked out in two ways|'+tag,r[1],s[1],1e-7); eq('range worked out in two ways|'+tag,r[2],s[2],1e-7)
        return out
    def signs(P,s,tag,said):
        """how often a find beats its own similar stocks in what the screener looks for: half = no different. True: they do not differ in the idea itself"""
        groups=defaultdict(list); same=False
        for t,i,u,*_ in P: groups[t,i].append(u)
        for main,names in zip((True,False),SIGNALS[s]):
            for w in names:
                b=[]
                for (t,i),l in groups.items():
                    x=SIG[(t,*SEEN[s,t,i])].get(w); y=[v for v in (SIG[(u,*SEEN[s,t,i])].get(w) for u in l) if v is not None]
                    if x is not None and y: b.append(sum(1 if x>v else .5 if x==v else 0 for v in y)/len(y))
                known=len(b)/max(1,len(groups)); beats=sum(b)/len(b) if b else None; state='unknown' if beats is None or known<.8 else 'differs' if abs(beats-.5)>=.2-1e-12 else 'matched-away'; f=said[w]
                eq('what the screener looks for: known|'+tag+w,f['known'],known); eq('what the screener looks for: how often above its similar stocks|'+tag+w,f['above'],beats); eq('what the screener looks for: does it differ|'+tag+w,(f['main'],f['state']),(main,state)); same|=main and state=='matched-away'
        return same
    turn=lambda r:(-r[0],None if r[2] is None else -r[2],None if r[1] is None else -r[1],r[3],r[4]) if r[0] is not None else r
    for T in page['tracks']:
        intra=T['key']=='intraday'; asked=[]
        for h in T['horizons']:
            span=1 if intra else h+1; U=(page['ruler'] or {}).get(f"{T['key']}|{h}"); fair=not page['ruler'] or bool(U and U['ok'])
            for c in page['cards'][str(h)]:
                tag=f"{c['key']} {h} "; P,every,pairs=rows(c,own,h,intra,tag,c['key']); eq('counted + left out|'+tag,c['compared']+len(c['left']),sum(f[0]==c['key'] for f in finds)); q=numbers(P,span,tag); done=[(t,i,a) for t,i,a in every if a[0]=='ok']; gaps,like=alike(pairs); r=told[c['key'],h]
                eq('similar stocks alike?|'+tag,r['match']['balance'],like)
                base=dict(all=len(every),done=len(done),days=len({i for _,i,_ in done}),stocks=len({t for t,_,_ in done}),periods=len({i//span for _,i,_ in done}),matched=len(pairs),alike=like,same=signs(P,c['key'],tag,{f['key']:f for f in r['match']['features']})); eq('separate time periods|'+tag,c['periods'],base['periods'])
                for k,at in(('up',6),('down',7)):
                    eq('percent: finds|'+tag+k,c[k]['rate'],q[k][0]); eq('percent: similar stocks|'+tag+k,c[k]['normal'],q[k][1]); eq('range: strong moves|'+tag+k,c[k]['low'],q[k][2][1],1e-6); eq('range: strong moves|'+tag+k,c[k]['high'],q[k][2][2],1e-6); eq('how many strong|'+tag+k,c[k]['n'],len({p[:2] for p in P if band(p[3][1],p[3][2])==(1 if k=='up' else -1)}))
                    H=[(t,i,a[at]) for t,i,a in every if len(a)>6]; ok=[(x[1],1,i//span,t,None,(t,i)) for t,i,x in H if x[0]=='ok']; op=[x[1] for _,_,x in H if x[0]=='open']; hold=rng(ok,span); worst=None if any(x is None for x in op) else (sum(x[0] for x in ok)+sum(op))/max(1,len(ok)+len(op))
                    eq('held to the end, after costs|'+tag+k,c[k]['hold'],hold[0]); eq('held to the end: finds|'+tag+k,(c[k]['held'],c[k]['open']),(len(ok),len(op)))
                    if op: eq('held to the end: as a total loss|'+tag+k,c[k]['lost'],worst)
                    asked.append((c,k,h,fair,len(op),worst,dict(base,lift=q[k][2],lean=q['space'][2] if k=='up' else turn(q['space'][2]),hold=hold)))
                s=c['space']; eq('space above: finds|'+tag,s['rate'],q['space'][0]); eq('space above: similar stocks|'+tag,s['normal'],q['space'][1]); eq('space above: range|'+tag,s['low'],q['space'][2][1],1e-6); eq('space above: range|'+tag,s['high'],q['space'][2][2],1e-6)
                side=winner(q['space'][2]) if P else None; eq('which side wins|'+tag,s['side'],side)
                if P: more=lambda k:c[k]['rate']-c[k]['normal']>=LEAST; said=c['headline'].lower().replace('so far: ','').replace(' without more strong moves up',' without more strong moves').replace(' without more strong moves down',' without more strong moves'); eq('words: the headline|'+tag,said,headline(side,more('up'),more('down')).lower())
                # apart: finds without enough similar stocks of their own industry, against other industries
                x=c.get('other') or dict(rows=[],compared=0,similar=0); eq('other industries: a find in both|'+tag,len({(r_['s'],r_['d']) for r_ in x['rows']}&{(r_['s'],r_['d']) for r_ in c['rows']}),0); P,_,pairs=rows(x,others,h,intra,'other industries '+tag,c['key'])
                if P:
                    q=numbers(P,span,tag+'other'); gaps,like=alike(pairs); eq('other industries: alike?|'+tag,x['balance'],like)
                    for k,v in gaps.items(): eq('other industries: average gap|'+tag+k,x['gaps'][k],v,digits=3)
                    for k in('up','down','space'): eq('other industries: percent|'+tag+k,x[k]['rate'],q[k][0]); eq('other industries: percent|'+tag+k,x[k]['normal'],q[k][1]); eq('other industries: range|'+tag+k,x[k]['low'],q[k][2][1],1e-6); eq('other industries: range|'+tag+k,x[k]['high'],q[k][2][2],1e-6)
        # the labels, once every question of the track is known
        for p,b,(c,k,h,fair,open_,worst,q) in zip(luck([a[6]['lift'][3] for a in asked]),luck([weaker(a[6]['lift'],a[6]['lean']) for a in asked]),asked):
            tag=f"{c['key']} {h} {k}"; key,why=judge(dict(q,luck=p,both=b)); r=told[c['key'],h]['long' if k=='up' else 'short']; eq('words: the answer|'+tag,r['key'],key)
            if why: eq('words: the reasons|'+tag,r['why'],why)
            if k=='up': eq('chance of luck, all questions together|'+tag,r['q'],p,1e-6)
            eq('chance of luck, strong moves and direction together|'+tag,r['both'],b,1e-6)
            eq('words: the label|'+tag,c[k]['label'],word(key,1-q['done']/q['all'] if q['all'] else 0,open_,worst,fair))
    for key,x in (page['ruler'] or {}).items():
        for a in x['at']:
            c=tally[key,a['minute']]; q=c['moves']-c['noU']; eq('check of U: moves|'+key,(a['moves'],a['noU'],a['stocks'],a['short']),(c['moves'],c['noU'],held[key,a['minute']],c['short']))
            for w in('up','down','far'): eq('check of U: share|'+key+w,a[w],c[w]/q if q else None)
            strong=(c['up']+c['down'])/q if q else None; eq('check of U: passed|'+key,a['why'],'too-few' if held[key,a['minute']]<100 or c['moves']<500 else 'no-u' if c['noU']>.1*c['moves'] else 'too-long' if strong<.1 else 'too-short' if strong>.25 else None)
    print('finds',len(finds),'reasons',dict(Counter(l['why'] for x in page['cards'].values() for c in x for l in c['left'])),'labels',dict(Counter(c[k]['label'] for x in page['cards'].values() for c in x for k in('up','down'))))
    B=Counter(x[0].split('|')[0] for x in bad)
    for k,v in n.items(): print(f'{v:7d} compared, {B[k]:5d} different  {k}')
    print(sum(n.values()),'compared,',len(bad),'differences'); [print(x) for x in bad[:12]]
    return 1 if bad else 0
if __name__=='__main__': sys.exit(main())
