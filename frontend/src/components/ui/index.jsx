import React, {useEffect,useRef} from 'react';
import {X, ArrowUpRight, Flame, Heart, Shirt, Plus, Sparkles, ShoppingBag, SlidersHorizontal, Trash2} from 'lucide-react';
import {categoryNames,formatSold,money,occasionNames,productSold,productTotalStock} from '../../../../shared/contracts/index.mjs';
import {trySetUrl,tryUrl} from '../../app/api.js';

export function Link({ to, navigate, onClick, children, ...props }) {
  return <a href={to} {...props} onClick={e=>{onClick?.(e); if (!e.defaultPrevented && e.button===0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {e.preventDefault();navigate(to);}}}>{children}</a>;
}
export function IconButton({label,children,...props}) {
  return <button type="button" title={label} aria-label={label} {...props} className={`icon-btn ${props.className||''}`}>{children}</button>;
}
export function Dialog({title,eyebrow,close,children,drawer=false}) {
  const dialog=useRef(null);
  useEffect(()=>{
    const node=dialog.current, focus=document.activeElement;
    node.showModal();
    const overflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return ()=>{node.close();document.body.style.overflow=overflow;focus?.focus?.();};
  },[]);
  return <dialog ref={dialog} className={drawer?'dialog drawer':'dialog'} aria-label={title} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget)close();}}>
    <div className="dialog-inner">
      <div className="dialog-heading"><div>{eyebrow&&<span className="eyebrow">{eyebrow}</span>}<h2>{title}</h2></div><IconButton label="Đóng" onClick={close}><X size={21}/></IconButton></div>
      {children}
    </div>
  </dialog>;
}
export function Empty({icon:Icon=ShoppingBag,title,children}) {
  return <div className="empty"><span className="empty-icon"><Icon size={25}/></span><h3>{title}</h3>{children}</div>;
}
export function ProductCard({record,navigate,onCart,onDetail,index,isFavorite=false,onToggleFavorite,rank,showSold=false}) {
  const {product:p,match,reasons}=record;
  const [imgDead,setImgDead]=React.useState(false);
  React.useEffect(()=>{setImgDead(false);},[p.image]);
  if (imgDead) return null;
  const sold=productSold(p);
  const soldOut=productTotalStock(p)<=0;
  return <article className={`product${rank?' product-bestseller':''}${soldOut?' is-sold-out':''}`}>
    <div className="product-media">
      <button className="photo-hit" onClick={()=>onDetail(p)} aria-label={`Xem chi tiết ${p.name}`}><img src={p.image} alt={p.name} loading={index<5?'eager':'lazy'} width="420" height="560" onError={()=>setImgDead(true)}/></button>
      {soldOut?<span className="sold-out-tag">Hết hàng</span>:rank?<span className={`rank-tag${rank===1?' is-top':''}`}>#{rank} Bán chạy</span>:p.badge&&<span className="product-tag">{p.badge}</span>}
      {match&&!rank&&!soldOut&&<span className="match-tag" title={reasons.join(' · ')}><Sparkles size={12}/> Phù hợp {match}</span>}
      {onToggleFavorite&&<button type="button" className={`fav-btn${isFavorite?' is-fav':''}`} aria-pressed={isFavorite} aria-label={isFavorite?`Bỏ yêu thích ${p.name}`:`Lưu ${p.name} vào yêu thích`} title={isFavorite?'Bỏ yêu thích':'Thêm vào yêu thích'} onClick={()=>onToggleFavorite(p)}><Heart size={15} fill={isFavorite?'currentColor':'none'}/></button>}
      {!onToggleFavorite&&<button className="round-detail" title="Chi tiết sản phẩm" aria-label={`Chi tiết ${p.name}`} onClick={()=>onDetail(p)}><ArrowUpRight size={15}/></button>}
    </div>
    <div className="product-data">
      <div className="product-row">
        <button className="product-name" onClick={()=>onDetail(p)} title={p.name}>{p.name}</button>
      </div>
      <p className="product-meta">
        {match&&!rank&&!soldOut&&<span className="star-seller" aria-hidden="true"><Sparkles size={13}/></span>}
        <span>{categoryNames[p.category]} · {p.color}</span>
      </p>
      <div className="product-foot-row">
        <strong className="product-price">{money(p.price)}</strong>
        {(showSold||rank)&&<span className="sold-count" title={`Đã bán ${sold} sản phẩm`}><Flame size={12}/> Đã bán {formatSold(sold)}</span>}
      </div>
    </div>
    <div className="product-actions">
      <Link className="btn btn-outline" to={tryUrl(p.id)} navigate={navigate}><Shirt size={15}/> Thử đồ</Link>
      <IconButton label={soldOut?`${p.name} đã hết hàng`:`Thêm ${p.name} vào giỏ`} disabled={soldOut} onClick={()=>onCart(p)}><Plus size={18}/></IconButton>
    </div>
  </article>;
}
export function FavoritesDrawer({items,close,navigate,onCart,onDetail,onRemove}) {
  return <Dialog title="Danh sách yêu thích" eyebrow={`SAVED · ${items.length} SẢN PHẨM`} close={close} drawer>
    {!items.length?<Empty icon={Heart} title="Chưa có sản phẩm yêu thích">
      <p>Nhấn biểu tượng trái tim trên sản phẩm bạn thích để lưu lại, so sánh và thử đồ bất cứ lúc nào.</p>
      <button className="btn btn-primary" onClick={close}>Khám phá cửa hàng</button>
    </Empty>:<>
      <div className="fav-list">
        {items.map(p=><article className="fav-line" key={p.id}>
          <button className="fav-thumb" onClick={()=>{close();onDetail(p);}} aria-label={`Xem chi tiết ${p.name}`}><img src={p.image} alt={p.name}/></button>
          <div className="fav-info">
            <button className="fav-name" onClick={()=>{close();onDetail(p);}}>{p.name}</button>
            <small>{categoryNames[p.category]} · {p.color} · Đã bán {formatSold(productSold(p))}</small>
            <strong>{money(p.price)}</strong>
            <div className="fav-actions">
              <Link className="btn btn-outline btn-sm" to={tryUrl(p.id)} navigate={navigate} onClick={close}><Shirt size={14}/> Thử đồ</Link>
              <button type="button" className="btn btn-primary btn-sm" disabled={productTotalStock(p)<=0} onClick={()=>{close();onCart(p);}}><ShoppingBag size={14}/> {productTotalStock(p)<=0?'Hết hàng':'Thêm giỏ'}</button>
            </div>
          </div>
          <IconButton label={`Bỏ ${p.name} khỏi yêu thích`} className="fav-remove" onClick={()=>onRemove(p)}><Trash2 size={15}/></IconButton>
        </article>)}
      </div>
      {items.length>=2&&<div className="fav-drawer-foot">
        <Link className="btn btn-primary wide" to={trySetUrl(items.slice(0,4).map(p=>p.id))} navigate={navigate} onClick={close}><Sparkles size={15}/> Phối thử các món đã lưu</Link>
      </div>}
    </>}
  </Dialog>;
}
export function FilterBar({filters,change}) {
  return <div className="filters">
    <div className="tabs" aria-label="Danh mục">
      {[['','Tất cả'],...Object.entries(categoryNames),['outfit','Set AI']].map(([id,name])=><button key={id} className={filters.category===id?'current':''} aria-pressed={filters.category===id} onClick={()=>change('category',id)}>{id==='outfit'&&<Sparkles size={14}/>} {name}</button>)}
    </div>
    <div className="filter-selects"><SlidersHorizontal size={17} aria-hidden="true"/>
      <select aria-label="Tông da" value={filters.tone} onChange={e=>change('tone',e.target.value)}><option value="">Tông da</option><option value="light">Da sáng</option><option value="medium">Da trung tính</option><option value="deep">Da ngăm</option></select>
      <select aria-label="Dịp mặc" value={filters.occasion} onChange={e=>change('occasion',e.target.value)}><option value="">Dịp mặc</option>{Object.entries(occasionNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
      <select aria-label="Sắp xếp" value={filters.sort} onChange={e=>change('sort',e.target.value)}><option value="">Đề xuất</option><option value="newest">Mới nhất</option><option value="price-asc">Giá: thấp đến cao</option><option value="price-desc">Giá: cao đến thấp</option></select>
    </div>
  </div>;
}
