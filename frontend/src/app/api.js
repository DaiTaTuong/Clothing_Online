export async function api(path, method='GET', data, signal) {
  const r=await fetch('/api'+path,{ method, signal, ...(data===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}) });
  const text=await r.text();
  let result={};
  if (text) {
    try { result=JSON.parse(text); }
    catch { result={ message: r.ok ? 'Phản hồi từ máy chủ không hợp lệ.' : `Lỗi máy chủ (${r.status}). Vui lòng thử lại.` }; }
  }
  if (!r.ok) throw Object.assign(new Error(result.message||'Không thể kết nối. Hãy thử lại.'),{code:result.code,status:r.status});
  return result;
}
export const tryUrl = id => '/fitting-room'+(id?'?item_id='+encodeURIComponent(id):'');
export const trySetUrl = ids => '/fitting-room'+(ids?.length?'?items='+encodeURIComponent(ids.join(',')):'');
