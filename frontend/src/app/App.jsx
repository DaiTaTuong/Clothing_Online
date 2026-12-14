import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ArrowUpRight, ChevronRight, CircleAlert, CreditCard, Heart, Menu, Pencil, Ruler, Search, Shirt, ShoppingBag, Sparkles, Store, UserRound, X} from 'lucide-react';
import {COMBO_DISCOUNT_RATE, genders,tones} from '../../../shared/contracts/index.mjs';
import {api,tryUrl} from './api.js';
import {FavoritesDrawer,IconButton,Link} from '../components/ui/index.jsx';
import {Account,Cart,ProfileDialog,ProfileSetup,SizeDialog} from '../features/shop/Account.jsx';
import {Shop} from '../features/shop/Shop.jsx';
import {Fitting} from '../features/fitting-room/Fitting.jsx';
import {Checkout} from '../features/shop/Checkout.jsx';
import {Chat} from '../features/chat/Chat.jsx';
const emptyCart={items:[],count:0,total:0};
const profileSetupPath='/onboarding/profile';
const comboPercent=Math.round(COMBO_DISCOUNT_RATE*100);
const promoItems=[
  `ƯU ĐÃI PHỐI SET: GIẢM ${comboPercent}% KHI MUA TỪ 2 DANH MỤC KHÁC NHAU (ÁO + QUẦN/VÁY HOẶC ĐẦM)`,
  'TỰ ĐỘNG ÁP DỤNG TẠI GIỎ HÀNG & CHECKOUT — KHÔNG CẦN NHẬP MÃ',
  'THỬ ĐỒ AI MIỄN PHÍ TRƯỚC KHI ĐẶT · ĐẶT CẢ BỘ NHANH TẠI PHÒNG THỬ ĐỒ',
];
const location=()=>window.location.pathname+window.location.search;
export function App(){
  const [route,setRoute]=useState(location),[session,setSession]=useState(null),[products,setProducts]=useState({});
  const [dialog,setDialog]=useState(null),[chat,setChat]=useState(false),[item,setItem]=useState(''),[toast,setToast]=useState(''),[initError,setInitError]=useState(''),[redo,setRedo]=useState(0),[catalogVersion,setCatalogVersion]=useState(0),[menu,setMenu]=useState(false),[collapsed,setCollapsed]=useState(false);
  const [search,setSearch]=useState(()=>new URLSearchParams(window.location.search).get('q')||'');
  const [guestMode,setGuestMode]=useState(()=>sessionStorage.getItem('forme.guest')==='1');
  // Lượt thử AI gắn với các món vừa thêm vào giỏ; gửi kèm khi đặt hàng (giữ qua lần tải lại trang).
  const [tryOnJobId,setTryOnJobId]=useState(()=>sessionStorage.getItem('forme.tryOnJobId'));
  useEffect(()=>{if(tryOnJobId)sessionStorage.setItem('forme.tryOnJobId',tryOnJobId);else sessionStorage.removeItem('forme.tryOnJobId');},[tryOnJobId]);
  const notice=useRef(0);
  const notify=useCallback(text=>{setToast(text);clearTimeout(notice.current);notice.current=setTimeout(()=>setToast(''),3600);},[]);
  const favKey=`forme.favorites.${session?.user?.id||'guest'}`;
  const [favoriteIds,setFavoriteIds]=useState([]);
  useEffect(()=>{
    try{const raw=localStorage.getItem(favKey);const parsed=raw?JSON.parse(raw):[];setFavoriteIds(Array.isArray(parsed)?parsed:[]);}
    catch{setFavoriteIds([]);}
  },[favKey]);
  const toggleFavorite=useCallback(p=>{
    setFavoriteIds(prev=>{
      const exists=prev.includes(p.id);
      const next=exists?prev.filter(id=>id!==p.id):[p.id,...prev];
      try{localStorage.setItem(favKey,JSON.stringify(next));}catch{}
      notify(exists?`Đã bỏ ${p.name} khỏi yêu thích`:`Đã lưu ${p.name} vào yêu thích`);
      return next;
    });
  },[favKey,notify]);
  const favoriteItems=favoriteIds.map(id=>products[id]).filter(Boolean);
  const close=useCallback(()=>setDialog(null),[]);
  const navigate=useCallback((to,top=true)=>{
    if(location()!==to) {window.history.pushState({},'',to);setRoute(to);}
    setMenu(false);
    if(top)window.scrollTo({top:0,behavior:'instant'});
  },[]);
  useEffect(()=>{const pop=()=>{setRoute(location());setMenu(false);setDialog(null);};window.addEventListener('popstate',pop);return()=>window.removeEventListener('popstate',pop);},[]);
  const refreshCatalog=useCallback(product=>{
    if(product)setProducts(current=>({[product.id]:product,...current}));
    setCatalogVersion(version=>version+1);
  },[]);
  useEffect(()=>{
    let active=true;setInitError('');
    api('/session').then(result=>{if(active)setSession(result);}).catch(error=>{if(active)setInitError(error.message);});
    return()=>{active=false;};
  },[redo]);
  useEffect(()=>{
    if(!session||session.profileSetupPending)return;
    const abort=new AbortController();
    const inventory=session.user?.role==='admin'&&session.settings?.demoAdmin;
    api(inventory?'/recommendations?gender=all':'/recommendations','GET',undefined,abort.signal)
      .then(result=>setProducts(Object.fromEntries(result.results.map(({product})=>[product.id,product]))))
      .catch(error=>{if(error.name!=='AbortError')setInitError(error.message);});
    return()=>abort.abort();
  },[catalogVersion,session?.user?.id,session?.profileVersion,session?.profileSetupPending,redo]);
  const [path,raw]=route.split('?'), params=new URLSearchParams(raw), query=params.get('q')||'';
  const fitting=path==='/fitting-room', account=path==='/account'||path==='/login', checkout=path==='/checkout', shop=!fitting&&!account&&!checkout;
  const standaloneAuth=account&&session&&!session.user;
  const setupPending=session?.user&&session.profileSetupPending;
  useEffect(()=>{
    if(!session)return;
    let target;
    if(setupPending)target=profileSetupPath;
    else if(path===profileSetupPath)target=session.user||guestMode?'/':'/account';
    else if(!session.user&&!guestMode&&path==='/'&&!query)target='/account';
    if(!target||path===target)return;
    window.history.replaceState({},'',target);
    setRoute(target);
    window.scrollTo(0,0);
  },[session,setupPending,guestMode,path,query]);
  const handleSession=useCallback(next=>{
    const wasAccount=window.location.pathname==='/account'||window.location.pathname==='/login';
    setSession(next);
    if(next?.user){
      sessionStorage.removeItem('forme.guest');
      setGuestMode(false);
      if(wasAccount&&!next.profileSetupPending)navigate('/');
    }else{
      sessionStorage.removeItem('forme.guest');
      setGuestMode(false);
    }
  },[navigate]);
  const continueAsGuest=useCallback(()=>{
    sessionStorage.setItem('forme.guest','1');
    setGuestMode(true);
    navigate('/');
  },[navigate]);
  useEffect(()=>setSearch(query),[query]);
  const profile=session?.profile, cart=session?.cart||emptyCart;
  async function saveProfile(p,say=true){const value=await api('/profile','PUT',p);setSession(value);if(say)notify('Đã lưu hồ sơ vóc dáng.');return value;}
  async function skipProfile(){setSession(await api('/profile/skip','POST'));}
  async function saveAddresses(addresses,say=true){const value=await api('/addresses','PUT',{addresses});setSession(value);if(say)notify('Đã cập nhật sổ địa chỉ nhận hàng.');return value;}
  async function add(p,size){const next=await api('/cart/items','POST',{productId:p.id,size});setSession(s=>({...s,cart:next}));notify(`Đã thêm ${p.name} · size ${size}`);}
  async function addOutfit(items){const next=await api('/cart/items','POST',{items});setSession(s=>({...s,cart:next}));}
  async function updateCart(p,quantity){const next=await api('/cart/items',quantity===0?'DELETE':'PATCH',{productId:p.productId,size:p.size,quantity});setSession(s=>({...s,cart:next}));}
  const onCart=p=>setDialog({type:'size',product:p,showTry:false});
  const onDetail=p=>setDialog({type:'size',product:p,showTry:true});
  const editProfile=()=>setDialog({type:'profile'});
  const submitSearch=e=>{e.preventDefault();navigate(search.trim()?'/?q='+encodeURIComponent(search.trim()):'/');};
  const userName=session?.user?.name||'Khách';
  const userInitial=userName.trim().charAt(0).toUpperCase();
  const toggleRail=()=>{
    if(window.innerWidth<=640) setMenu(v=>!v);
    else setCollapsed(v=>!v);
  };
  if(setupPending)return <ProfileSetup session={session} save={saveProfile} skip={skipProfile}/>;
  if(!session||standaloneAuth||path===profileSetupPath){
    return <>
      {initError&&<div className="boot-error auth-boot-error" role="alert"><CircleAlert size={16}/> {initError} <button className="text-button" onClick={()=>setRedo(n=>n+1)}>Tải lại</button></div>}
      {standaloneAuth?<Account session={session} onSession={handleSession} onContinueGuest={continueAsGuest} {...{products,navigate,editProfile,notify}}/>:
        !initError&&<main className="shell page-loading" aria-busy="true">Đang tải…</main>}
      {toast&&<div className="toast" role="status">{toast}<IconButton label="Đóng thông báo" onClick={()=>setToast('')}><X size={15}/></IconButton></div>}
    </>;
  }
  return <div className={`app-shell${collapsed?' is-collapsed':''}`}>
    <aside className={`rail${menu?' is-open-mobile':''}`} aria-label="Thanh điều hướng Studio">
      <div className="rail-head">
        <Link to="/" navigate={navigate} className="brand rail-title" aria-label="FORME Studio, cửa hàng">
          <strong>FORME<span>°</span></strong>
          <small>STUDIO</small>
        </Link>
        <div className="rail-head-actions">
          <IconButton label={`Giỏ hàng (${cart.count})`} className="mobile-cart-btn nav-cart" disabled={!session} onClick={()=>setDialog({type:'cart'})}>
            <ShoppingBag size={19}/>{cart.count>0&&<span>{cart.count}</span>}
          </IconButton>
          <button type="button" className="burger" aria-label={menu||collapsed?'Mở điều hướng':'Thu gọn điều hướng'} aria-expanded={menu||!collapsed} onClick={toggleRail}>
            {menu?<X size={19}/>:<Menu size={19}/>}
          </button>
        </div>
      </div>

      <div className="rail-body">
        <form className="search rail-search" role="search" onSubmit={submitSearch}>
          <button aria-label="Tìm kiếm" type="submit"><Search size={17}/></button>
          <input aria-label="Tìm sản phẩm" placeholder="Tìm áo, quần, phong cách…" value={search} maxLength={140} onChange={e=>setSearch(e.target.value)}/>
          {search&&<button aria-label="Xóa từ khóa" type="button" onClick={()=>{setSearch('');if(query)navigate('/');}}><X size={14}/></button>}
        </form>

        <nav className="nav" aria-label="Điều hướng chính">
          <Link to="/" navigate={navigate} className={`nav-item${shop?' is-active':''}`} aria-current={shop?'page':undefined}>
            <span className="ico"><Store size={18}/></span>
            <span className="nav-label">Cửa hàng</span>
          </Link>
          <Link to={tryUrl()} navigate={navigate} className={`nav-item${fitting?' is-active':''}`} aria-current={fitting?'page':undefined}>
            <span className="ico"><Shirt size={18}/></span>
            <span className="nav-label">Phòng thử đồ</span>
            <span className="nav-pill"><Sparkles size={12}/></span>
          </Link>
          <button type="button" className="nav-item" disabled={!session} onClick={()=>{setMenu(false);setDialog({type:'cart'});}} aria-label={`Giỏ hàng (${cart.count})`}>
            <span className="ico"><ShoppingBag size={18}/></span>
            <span className="nav-label">Giỏ hàng</span>
            {cart.count>0&&<span className="nav-badge">{cart.count}</span>}
          </button>
          <button type="button" className={`nav-item${dialog?.type==='favorites'?' is-active':''}`} onClick={()=>{setMenu(false);setDialog({type:'favorites'});}} aria-label={`Yêu thích (${favoriteItems.length})`}>
            <span className="ico"><Heart size={18}/></span>
            <span className="nav-label">Yêu thích</span>
            {favoriteItems.length>0&&<span className="nav-badge nav-badge-soft">{favoriteItems.length}</span>}
          </button>
          {(checkout||cart.count>0)&&<Link to="/checkout" navigate={navigate} className={`nav-item${checkout?' is-active':''}`} aria-current={checkout?'page':undefined}>
            <span className="ico"><CreditCard size={18}/></span>
            <span className="nav-label">Thanh toán</span>
          </Link>}
          <Link to="/account" navigate={navigate} className={`nav-item${account?' is-active':''}`} aria-current={account?'page':undefined}>
            <span className="ico"><UserRound size={18}/></span>
            <span className="nav-label">Tài khoản</span>
          </Link>
        </nav>

        <div className="rail-group">
          <h3>Hồ sơ &amp; Tiện ích</h3>
          <button type="button" className="channel" disabled={!session} onClick={()=>{setMenu(false);editProfile();}} aria-label="Hồ sơ vóc dáng">
            <span className="channel-badge"><Ruler size={14}/></span>
            <span className="channel-body">
              <b>{profile?`${profile.height} cm · ${profile.weight} kg`:'Hồ sơ vóc dáng'}</b>
              <span>{profile?`${profile.gender&&profile.gender!=='unisex'?`Đồ ${genders[profile.gender].toLowerCase()} · `:''}Tông ${tones[profile.tone].name.toLowerCase()}`:'Cập nhật số đo gợi ý size'}</span>
            </span>
            <span className="edit" aria-hidden="true"><Pencil size={14}/></span>
          </button>
          {session&&!account&&!checkout&&<button type="button" className="channel" onClick={()=>{setMenu(false);setChat(true);}}>
            <span className="channel-badge ghost"><Sparkles size={14}/></span>
            <span className="channel-body">
              <b>FORME Stylist</b>
              <span>Nhờ AI tư vấn phối đồ</span>
            </span>
          </button>}
        </div>

        <div className="rail-foot">
          <Link to="/account" className="user" navigate={navigate} aria-label="Tài khoản" title={userName}>
            <span className="user-avatar" aria-hidden="true">{session?.user?userInitial:<UserRound size={16}/>}</span>
            <span className="user-meta">
              <b>{userName}</b>
              <small>{session?.user?'Thành viên Studio':'Chế độ khách'}</small>
            </span>
            <span className="chev" aria-hidden="true"><ChevronRight size={15}/></span>
          </Link>
        </div>
      </div>
    </aside>

    <div className="app-main">
      <div className="promo-marquee" role="region" aria-label="Thông báo ưu đãi phối set">
        <div className="promo-marquee-track">
          <div className="promo-marquee-group">
            {promoItems.map((text,i)=><span className="promo-marquee-item" key={i}><Sparkles size={13} aria-hidden="true"/> {text}</span>)}
          </div>
          <div className="promo-marquee-group" aria-hidden="true">
            {promoItems.map((text,i)=><span className="promo-marquee-item" key={'dup-'+i}><Sparkles size={13} aria-hidden="true"/> {text}</span>)}
          </div>
        </div>
      </div>
      {initError&&<div className="shell boot-error" role="alert"><CircleAlert size={16}/> {initError} <button className="text-button" onClick={()=>setRedo(n=>n+1)}>Tải lại</button></div>}
      {fitting?<Fitting session={session} products={products} itemId={params.get('item_id')||''} itemsParam={params.get('items')||''} look={params.get('look')} navigate={navigate} onSession={setSession} {...{saveProfile,onCart,notify}} addToCart={add} addOutfitToCart={addOutfit} onItem={setItem} onTryOnLinked={setTryOnJobId}/>:
        checkout?<Checkout session={session} onSession={setSession} onSaveAddresses={saveAddresses} navigate={navigate} tryOnJobId={params.get('tryOnJobId')||tryOnJobId} onCatalogChange={refreshCatalog} onOrderCreated={()=>{setTryOnJobId(null);refreshCatalog();}}/>:
        account?<Account session={session} onSession={handleSession} onContinueGuest={continueAsGuest} onCatalogChange={refreshCatalog} onSaveAddresses={saveAddresses} {...{products,navigate,editProfile,notify}}/>:
        <Shop {...{session,navigate,query,onCart,onDetail,products,favoriteIds,catalogVersion}} onToggleFavorite={toggleFavorite} openFavorites={()=>setDialog({type:'favorites'})} openChat={()=>setChat(true)} />}
      <footer className="site-footer"><div className="shell footer-inner"><Link to="/" navigate={navigate} className="brand"><strong>FORME<span>°</span></strong><small>STUDIO</small></Link><span>© {new Date().getFullYear()} FORME Studio</span><Link to={tryUrl()} navigate={navigate}>Phòng thử đồ <ArrowUpRight size={15}/></Link></div></footer>
    </div>

    {session&&!account&&!checkout&&<Chat open={chat} setOpen={setChat} session={session} {...{products,navigate}} page={fitting?'fitting':'shop'} productId={fitting?item:undefined}/>}
    {dialog?.type==='profile'&&session&&<ProfileDialog {...{session,close,navigate}} save={saveProfile}/>}
    {dialog?.type==='size'&&<SizeDialog product={dialog.product} showTry={dialog.showTry} {...{profile,close,navigate,add}}/>}
    {dialog?.type==='cart'&&<Cart {...{cart,session,close,notify,tryOnJobId,navigate}} update={updateCart} onSaveAddresses={saveAddresses} onCatalogChange={refreshCatalog} onOrderCreated={nextCart=>{setSession(s=>({...s,cart:nextCart||emptyCart}));setTryOnJobId(null);refreshCatalog();}}/>}
    {dialog?.type==='favorites'&&<FavoritesDrawer items={favoriteItems} {...{close,navigate,onCart,onDetail}} onRemove={toggleFavorite}/>}
    {toast&&<div className="toast" role="status">{toast}<IconButton label="Đóng thông báo" onClick={()=>setToast('')}><X size={15}/></IconButton></div>}
  </div>;
}
