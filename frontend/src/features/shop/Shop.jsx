import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ArrowDown,ArrowDownRight,ArrowUpRight,Flame,Heart,SearchX,Shirt,Sparkles} from 'lucide-react';
import {bodyShape,COMBO_DISCOUNT_RATE,productSold,tones} from '../../../../shared/contracts/index.mjs';
import {api} from '../../app/api.js';
import {Empty,FilterBar,Link,ProductCard} from '../../components/ui/index.jsx';

const defaults={category:'',tone:'',occasion:'',sort:''};
const SEARCH_CACHE_TTL_MS=60_000;
const SEARCH_CACHE_MAX=48;
const searchCache=new Map();

function readSearchCache(key){
  const hit=searchCache.get(key);
  if(!hit)return null;
  if(Date.now()>=hit.expiresAt){searchCache.delete(key);return null;}
  return hit.results;
}
function writeSearchCache(key,results){
  if(searchCache.size>=SEARCH_CACHE_MAX){
    const oldest=searchCache.keys().next().value;
    if(oldest!==undefined)searchCache.delete(oldest);
  }
  searchCache.set(key,{results,expiresAt:Date.now()+SEARCH_CACHE_TTL_MS});
}

export function Shop({navigate,session,query,onCart,onDetail,openChat,products={},favoriteIds=[],onToggleFavorite,openFavorites,catalogVersion=0}) {
  const [filters,setFilters]=useState(defaults), [results,setResults]=useState(null), [loading,setLoading]=useState(true), [error,setError]=useState(''), [limit,setLimit]=useState(8), [refresh,setRefresh]=useState(0);
  const catalog=useRef(null);
  const lastRefresh=useRef(0);
  const profileKey=useMemo(()=>JSON.stringify(session?.profile||null),[session?.profile]);
  useEffect(()=>{
    if(!session)return;
    const cacheKey=JSON.stringify([session?.conversationId||'',session?.profileVersion||0,profileKey,catalogVersion,query,filters.category,filters.tone,filters.occasion,filters.sort]);
    const forceFresh=refresh!==lastRefresh.current;
    lastRefresh.current=refresh;
    if(!forceFresh){
      const cached=readSearchCache(cacheKey);
      if(cached){
        setError('');
        setResults(cached);
        setLoading(false);
        return;
      }
    }
    const abort=new AbortController();
    setError('');
    setLoading(true);
    const {category,...rest}=filters;
    api('/search','POST',{...rest,category:category==='outfit'?'':category,outfit:category==='outfit',q:query},abort.signal)
      .then(r=>{
        writeSearchCache(cacheKey,r.results);
        setResults(r.results);
        setLoading(false);
      })
      .catch(e=>{
        if(e.name!=='AbortError'){
          setError(e.message);
          setLoading(false);
        }
      });
    return ()=>abort.abort();
  },[filters,session?.conversationId,session?.profileVersion,profileKey,query,refresh,catalogVersion]);
  useEffect(()=>{if(query) catalog.current?.scrollIntoView({behavior:'smooth'});},[query]);
  const prefGender=session?.profile?.gender||'';
  const bestsellers=useMemo(()=>Object.values(products)
    .filter(p=>!(prefGender==='male'||prefGender==='female')||p.gender===prefGender||p.gender==='unisex')
    .sort((a,b)=>productSold(b)-productSold(a))
    .slice(0,5)
    .map(product=>({productId:product.id,product,match:null,reasons:[]})),[products,prefGender]);
  const favSet=useMemo(()=>new Set(favoriteIds),[favoriteIds]);
  const favoriteRecords=useMemo(()=>favoriteIds.map(id=>products[id]).filter(Boolean).map(product=>({productId:product.id,product,match:null,reasons:[]})),[favoriteIds,products]);
  const p=session?.profile;
  return <main className="shell shop">
    <section className="hero" aria-label="Bộ sưu tập Forme Studio">
      <img className="hero-photo" src="/images/studio.jpg" alt="Người mẫu trong trang phục xanh sage của bộ ảnh studio" fetchPriority="high"/>
      <div className="hero-inner">
        <div className="eyebrow hero-kicker"><span/> FORME° STUDIO / COLLECTION 01</div>
        <h1>Mặc theo cách<br/><em>của bạn.</em></h1>
        <p>{p?`Chào ${session.user?.name?.split(' ').at(-1)||'bạn'}, khám phá trang phục hợp ${bodyShape(p)} và tông ${tones[p.tone].name.toLowerCase()}.`:'Tìm phom hợp dáng, màu hợp da và những món đồ bạn muốn mặc mỗi ngày.'}</p>
        <div className="hero-actions"><Link className="btn btn-light" to="/fitting-room" navigate={navigate}><Shirt size={17}/> Vào phòng thử đồ <ArrowUpRight size={15}/></Link><button className="btn btn-glass" onClick={openChat}><Sparkles size={16}/> Nhờ Stylist phối đồ</button></div>
      </div>
      <div className="hero-index"><span>01 / 01</span><ArrowDownRight size={14}/></div>
    </section>

    {!query&&bestsellers.length>0&&<section className="bestsellers" aria-label="Sản phẩm bán chạy">
      <div className="section-head">
        <div>
          <h2>Sản phẩm bán chạy</h2>
          <p className="section-sub">5 thiết kế tiêu biểu được đặt mua nhiều nhất tại FORME Studio.</p>
        </div>
        <div className="section-head-end">
          <span className="bestseller-pill"><Flame size={14}/> Top 5 tiêu biểu</span>
        </div>
      </div>
      <div className="bestseller-grid">
        {bestsellers.map((r,i)=><ProductCard key={r.productId} record={r} index={i} rank={i+1} showSold isFavorite={favSet.has(r.productId)} onToggleFavorite={onToggleFavorite} {...{navigate,onCart,onDetail}}/>)}
      </div>
    </section>}

    {!query&&favoriteRecords.length>0&&<section className="favorites-band" aria-label="Danh sách yêu thích">
      <div className="section-head">
        <div>
          <h2>Danh sách yêu thích</h2>
          <p className="section-sub">Những món đồ bạn đã lưu lại để so sánh hoặc thử đồ nhanh.</p>
        </div>
        <div className="section-head-end">
          <span className="result-count">{favoriteRecords.length} sản phẩm đã lưu</span>
          <button type="button" className="link-cta" onClick={openFavorites}><Heart size={15}/> Mở danh sách <ArrowUpRight size={15}/></button>
        </div>
      </div>
      <div className="product-grid">
        {favoriteRecords.slice(0,4).map((r,i)=><ProductCard key={r.productId} record={r} index={i} showSold isFavorite onToggleFavorite={onToggleFavorite} {...{navigate,onCart,onDetail}}/>)}
      </div>
    </section>}

    <section className="catalog" ref={catalog} aria-label="Danh mục sản phẩm">
      <div className="section-head">
        <div>
          <h2>{query?'Kết quả tìm kiếm':'Khám phá bộ sưu tập'}</h2>
          <p className="section-sub">{filters.category==='outfit'?`Gợi ý phối nguyên set — tự động giảm ${Math.round(COMBO_DISCOUNT_RATE*100)}% khi mua từ 2 danh mục khác nhau (Áo + Quần/Váy).`:p?`Gợi ý chọn lọc theo ${bodyShape(p)} và tông ${tones[p.tone].name.toLowerCase()}.`:'Khám phá các thiết kế nổi bật và thử trực tiếp trên vóc dáng của bạn.'}</p>
        </div>
        <div className="section-head-end">
          <span className="result-count">{loading?'Đang tải…':`${results?.length??0} sản phẩm`}</span>
          <Link className="link-cta" to="/fitting-room" navigate={navigate}>Mở phòng thử đồ <ArrowUpRight size={16}/></Link>
        </div>
      </div>
      {query&&<div className="query-row">Tìm “{query}” <button className="text-button" onClick={()=>navigate('/')}>Xóa tìm kiếm</button></div>}
      <FilterBar filters={filters} change={(key,value)=>{setLimit(8);setFilters({...filters,[key]:value});}}/>
      {error?<Empty icon={SearchX} title="Chưa tải được sản phẩm"><p>{error}</p><button className="btn btn-outline" onClick={()=>setRefresh(x=>x+1)}>Tải lại</button></Empty>:
        loading||results===null?<div className="product-grid" aria-label="Đang tải sản phẩm" aria-busy="true">{[0,1,2,3,4,5,6,7].map(i=><div className="skeleton-card" key={i} aria-hidden="true"><div className="skeleton skeleton-media"/><div className="skeleton-body"><div className="skeleton skeleton-line"/><div className="skeleton skeleton-line short"/><div className="skeleton skeleton-line price"/></div></div>)}</div>:
        !results.length?<Empty icon={SearchX} title="Không có sản phẩm phù hợp"><p>Thử từ khóa khác hoặc bỏ bớt bộ lọc.</p><button className="btn btn-outline" onClick={()=>{setFilters(defaults);navigate('/');}}>Xóa bộ lọc</button></Empty>:
        <><div className="product-grid">{results.slice(0,limit).map((r,i)=><ProductCard key={r.productId} record={r} index={i} showSold isFavorite={favSet.has(r.productId)} onToggleFavorite={onToggleFavorite} {...{navigate,onCart,onDetail}}/>)}</div>
          {limit<results.length&&<div className="load-more"><button className="btn btn-outline" onClick={()=>setLimit(n=>n+8)}>Xem thêm sản phẩm <ArrowDown size={16}/></button></div>}</>}
    </section>
  </main>;
}
