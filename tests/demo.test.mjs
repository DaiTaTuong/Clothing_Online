import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';
import { answer, ranked } from '../backend/src/modules/stylist/rules.mjs';
import { extractJsonReplyPreview, selectCatalogForPrompt } from '../backend/src/modules/stylist/llm.mjs';
import { products, unregisterProduct } from '../data/catalog.mjs';
import { fitSize, sampleProfile } from '../shared/contracts/index.mjs';

test('Truy vấn AI Stylist tuân thủ danh mục, màu sắc, dịp mặc, tồn kho và ngân sách', () => {
  const cases = [
    ['áo sơ mi đi làm cho da ngăm dưới 500k', p=>p.cut==='shirt'&&p.occasions.includes('office')&&p.tones.includes('deep')&&p.price<=500000],
    ['quần đi làm dưới 650k',p=>p.category==='bottoms'&&p.occasions.includes('office')&&p.price<=650000],
    ['đầm dự tiệc dưới 900k',p=>p.category==='dresses'&&p.occasions.includes('formal')&&p.price<=900000],
    ['quần tây xanh navy',p=>p.cut==='pants'&&p.color==='Xanh navy'],
    ['áo size XL',p=>p.category==='tops'&&p.stock.XL>0],
    ['đầm dạo phố cho da sáng',p=>p.category==='dresses'&&p.occasions.includes('casual')&&p.tones.includes('light')],
    ['áo dưới 350.000',p=>p.category==='tops'&&p.price<=350000],
    ['đầm dưới 1,2 triệu',p=>p.category==='dresses'&&p.price<=1200000],
    ['áo thun xanh navy',p=>p.cut==='tee'&&p.color==='Xanh navy'],
    ['áo sát nách đen',p=>p.cut==='tank'&&p.color.toLowerCase().includes('đen')],
    ['quần be dưới 500k',p=>p.cut==='pants'&&p.color==='Be cát'&&p.price<=500000],
    ['áo trắng ngà',p=>p.category==='tops'&&p.color==='Trắng ngà'],
    ['đầm đi làm dưới 650k',p=>p.category==='dresses'&&p.occasions.includes('office')&&p.price<=650000],
    ['đầm dự tiệc',p=>p.category==='dresses'&&p.occasions.includes('formal')],
    ['áo thun tím mận',p=>p.cut==='tee'&&p.color==='Tím mận'],
    ['đầm đen công sở',p=>p.category==='dresses'&&p.color==='Đen'&&p.occasions.includes('office')],
    ['quần hack chiều cao',p=>p.category==='bottoms'],
    ['Tìm quần hack chiều cao',p=>p.category==='bottoms'],
    ['Tư vấn đồ đi làm',p=>p.occasions.includes('office')],
    ['áo cổ bẻ',p=>p.category==='tops'],
    ['áo polo đi chơi',p=>p.cut==='tee'&&p.occasions.includes('casual')],
    ['tìm áo nam đi chơi',p=>p.category==='tops'&&(p.gender==='male'||p.gender==='unisex')],
    ['quần ống loe đi làm',p=>p.cut==='pants'&&p.occasions.includes('office')],
    ['áo hai dây đi chơi',p=>p.cut==='tank'&&p.occasions.includes('casual')],
    ['quần ống đứng',p=>p.cut==='pants'],
    ['đầm ôm công sở',p=>p.cut==='dress'&&p.occasions.includes('office')],
    ['áo giá trên 500k',p=>p.category==='tops'&&p.price>=500000],
    ['quần trên 500.000',p=>p.category==='bottoms'&&p.price>=500000],
    ['áo từ 400k đến 700k',p=>p.category==='tops'&&p.price>=400000&&p.price<=700000],
    ['quần từ 500k trở lên',p=>p.category==='bottoms'&&p.price>=500000],
  ];
  for (const [q,accept] of cases) {
    const { results } = ranked({q},sampleProfile);
    assert.ok(results.length,q);
    assert.ok(results.every(r=>accept(r.product)),q);
  }
  assert.equal(ranked({q:'xyz123'}).results.length,0);
  assert.equal(ranked({q:'đầm dưới 50k'}).results.length,0);
  const set=ranked({q:'phối set đi làm dưới 1,2 triệu'},sampleProfile).results;
  assert.equal(set.length,2);
  assert.ok(set.reduce((n,r)=>n+r.product.price,0)<=1200000);
  const shirtSet=ranked({q:'phối set có áo sơ mi đi làm'},sampleProfile).results;
  assert.equal(shirtSet.length,2);
  assert.equal(shirtSet[0].product.cut,'shirt');
  assert.equal(shirtSet[1].product.category,'bottoms');
  const sampleBottom = products.find(p => p.category === 'bottoms');
  assert.match(answer('Tôi mặc size gì?',null,sampleBottom).text,/số đo/);
  assert.match(answer('Tôi mặc size gì?',{...sampleProfile,bust:89},sampleBottom).text,/size S/);
  const followup=answer('còn dưới 500k',sampleProfile,null,[{role:'user',text:'quần đi làm'}]);
  assert.deepEqual(followup.cards.map(r=>r.productId),['cream-skirt']);
  const switchFollowup=answer('còn quần đi làm thì sao',sampleProfile,null,[{role:'user',text:'áo sơ mi trắng ngà'}]);
  assert.ok(switchFollowup.cards.length>0);
  assert.ok(switchFollowup.cards.every(r=>r.product.category==='bottoms'));
  const maleOverride=ranked({q:'tìm áo nam đi chơi'},{...sampleProfile,gender:'female'}).results;
  assert.ok(maleOverride.length>0 && maleOverride.every(r=>r.product.gender==='male'||r.product.gender==='unisex'));
  const sisterOutfit=ranked({q:'phối đồ cho em gái'},sampleProfile).results;
  assert.equal(sisterOutfit.length,2);
  assert.ok(sisterOutfit.every(r=>r.product.gender==='female'||r.product.gender==='unisex'));
  const noFalseBo=ranked({q:'phối bộ đồ đi tiệc'},{...sampleProfile,gender:'female'}).results;
  assert.ok(noFalseBo.length>0 && noFalseBo.every(r=>r.product.gender==='female'||r.product.gender==='unisex'));
  const naturalMale=ranked({q:'mình là nam, tư vấn đồ đi chơi'},sampleProfile).results;
  assert.ok(naturalMale.length>0 && naturalMale.every(r=>r.product.gender==='male'||r.product.gender==='unisex'));
  const maleFormal=ranked({q:'đồ nam đi tiệc'},sampleProfile).results;
  assert.ok(maleFormal.length>0 && maleFormal.every(r=>r.product.gender==='male'||r.product.gender==='unisex'));
  const rememberMale=answer('gợi ý áo đi làm',sampleProfile,null,[{role:'user',text:'mình là nam cao 1m75'}]);
  assert.ok(rememberMale.cards.length>0 && rememberMale.cards.every(r=>r.product.gender==='male'||r.product.gender==='unisex'));
  assert.equal(answer('cảm ơn',sampleProfile,null).cards.length,0);
  assert.equal(answer('shop giao hàng mất bao lâu?',sampleProfile,null).cards.length,0);
  assert.match(answer('nên mặc cổ gì cho khuôn mặt tròn',{...sampleProfile,faceShape:'round'},null).text,/cổ chữ V/);
  const measureReply=answer('quần áo này có phải xét thêm chiều cao lẫn cân nặng ko',sampleProfile,null);
  assert.equal(measureReply.cards.length,0);
  assert.match(measureReply.text,/chiều cao và cân nặng/);
  assert.equal(answer('chào em nha',sampleProfile,null).cards.length,0);
  assert.equal(answer('cảm ơn shop nhiều nhé',sampleProfile,null).cards.length,0);
  const pronReply=answer('từ giờ xưng em gọi anh nhé',sampleProfile,null);
  assert.equal(pronReply.cards.length,0);
  assert.match(pronReply.text,/em.*anh/i);
  const cheapestTops=ranked({q:'áo giá rẻ nhất'},sampleProfile,true).results;
  assert.ok(cheapestTops.length>=2 && cheapestTops[0].product.price<=cheapestTops[1].product.price);
  const priciestTops=ranked({q:'áo đắt nhất'},sampleProfile,true).results;
  assert.ok(priciestTops.length>=2 && priciestTops[0].product.price>=priciestTops[1].product.price);
  const popularItems=ranked({q:'đầm bán chạy'},sampleProfile,true).results;
  assert.ok(popularItems.length>0 && popularItems.every(r=>r.product.category==='dresses'));
  for (const offTopic of ['hôm nay thời tiết thế nào','asdfghjkl','2 + 2 bằng mấy']) {
    const reply = answer(offTopic, sampleProfile, null);
    assert.equal(reply.cards.length, 0, offTopic);
    assert.match(reply.text, /chưa hiểu|không biết|ngoài phạm vi/i, offTopic);
  }
  const firstTopsReply = answer('áo đi làm', sampleProfile, null);
  const altTopsReply = answer('còn mẫu nào khác không?', sampleProfile, null, [
    { role: 'user', text: 'áo đi làm' },
    { role: 'assistant', text: firstTopsReply.text, cards: firstTopsReply.cards.map(c => ({ productId: c.productId })) },
  ]);
  assert.ok(altTopsReply.cards.length > 0);
  assert.ok(!altTopsReply.cards.some(c => firstTopsReply.cards.some(prev => prev.productId === c.productId)));
  const currentTee = products.find(p => p.id === 'sage-tee');
  const pairCurrentReply = answer('mẫu này phối với đồ gì đẹp?', sampleProfile, currentTee);
  assert.equal(pairCurrentReply.cards.length, 2);
  assert.equal(pairCurrentReply.cards[0].productId, 'sage-tee');
  assert.equal(pairCurrentReply.cards[1].product.category, 'bottoms');
  assert.match(pairCurrentReply.text, /5%/);
  assert.equal(extractJsonReplyPreview('{"reply":"Chào\\nbạn "'), 'Chào\nbạn ');
  const bigCatalog = [
    ...products.map(p => ({ ...p, availableSizes: ['M'] })),
    ...Array.from({ length: 10 }, (_, i) => ({
      id: `extra-item-${i}`,
      name: `Áo mở rộng ${i}`,
      gender: 'unisex',
      category: 'tops',
      cut: 'tee',
      color: 'Đen',
      price: 390000 + i * 10000,
      occasions: ['casual'],
      form: 'minimal',
      availableSizes: ['M'],
      description: 'Sản phẩm mở rộng.',
    })),
  ];
  const filteredPromptCatalog = selectCatalogForPrompt({
    availableCatalog: bigCatalog,
    message: 'áo đi làm',
    profile: sampleProfile,
    current: { id: 'extra-item-9' },
    maxItems: 18,
  });
  assert.equal(filteredPromptCatalog.length, 18);
  assert.ok(filteredPromptCatalog.some(p => p.id === 'extra-item-9'));
  assert.equal(fitSize(currentTee, { height: 178, weight: 74 }), '2XL');
  const hwSizeReply = answer('mình cao 1m72 nặng 65kg mặc áo polo size gì?', null, null);
  assert.ok(hwSizeReply.cards.length > 0);
  assert.equal(hwSizeReply.cards[0].recommendedSize, 'XL');
  assert.match(hwSizeReply.text, /size XL/i);
  const bmiRanked = ranked({ q: 'áo đi chơi' }, { height: 168, weight: 76 }, true).results;
  assert.ok(bmiRanked.some(r => r.reasons.includes('Phom thoải mái cân đối vóc dáng')));
  const tallRanked = ranked({ q: 'quần đi làm' }, { height: 175, weight: 62 }, true).results;
  assert.ok(tallRanked.some(r => r.reasons.includes('Tôn dáng người cao')));
  assert.equal(products.length, 17);
});

test('Khách và tài khoản giữ tách biệt dữ liệu riêng, giỏ hàng hợp lệ và cache thử đồ', async t => {
  const {server,store}=await createApp({file:':memory:',demo:true});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await store.close();});
  const origin='http://127.0.0.1:'+server.address().port;
  function client(){
    let sid='';
    return async (path,method='GET',body,expect=200) => {
      const r=await fetch(origin+'/api'+path,{method,headers:{Cookie:sid,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
      const c=r.headers.get('set-cookie');if(c)sid=c.split(';')[0];
      assert.equal(r.status,expect,`${method} ${path}`);
      return r.headers.get('content-type')?.startsWith('image/')?Buffer.from(await r.arrayBuffer()):r.json();
    };
  }
  const a=client(), b=client();
  const guest=await a('/session'), other=await b('/session');
  assert.notEqual(other.conversationId,guest.conversationId);
  await a('/admin/overview','GET',undefined,403);
  await a('/profile','PUT',{...sampleProfile,height:210},422);
  const session=await a('/profile','PUT',sampleProfile);
  assert.equal(session.profileVersion,1);
  const d={productId:'rose-knit',size:'S',quantity:1};
  assert.equal((await a('/cart/items','POST',d)).total,459000);
  await a('/cart/items','PATCH',{...d,quantity:99},422);
  assert.equal((await b('/cart')).count,0);
  const chat=await a('/chat','POST',{message:'áo sơ mi đi làm cho da ngăm dưới 500k'});
  assert.deepEqual(chat.messages[1].cards.map(x=>x.productId),['rose-knit']);
  await b('/conversations/'+chat.conversationId,'GET',undefined,404);
  const png=await sharp({create:{width:90,height:90,channels:3,background:'#c29d85'}}).png().toBuffer();
  await a('/media','POST',{image:'data:image/png;base64,YWJjZA=='},422);
  const media=await a('/media','POST',{image:'data:image/png;base64,'+png.toString('base64')},201);
  assert.equal((await a('/session')).faceId,media.id);
  await b('/media/'+media.id,'GET',undefined,404);
  await a('/media/'+media.id,'DELETE');
  await a('/media/'+media.id,'GET',undefined,404);
  const current=await a('/session');
  const jobBody={profileVersion:current.profileVersion,productId:d.productId};
  await a('/try-ons','POST',{...jobBody,profileVersion:1},409);
  const queued=await a('/try-ons','POST',jobBody,202);
  assert.equal((await a('/try-ons','POST',jobBody,202)).jobId,queued.jobId);
  await b('/jobs/'+queued.jobId,'GET',undefined,404);
  let job=queued;
  for(let i=0;i<30&&['queued','processing'].includes(job.status);i++){await sleep(75);job=await a('/jobs/'+queued.jobId);}
  assert.equal(job.status,'completed');assert.equal(job.mode,'2d');
  const {width,height}=await sharp(await a(job.imageUrl.slice(4))).metadata();
  assert.deepEqual([width,height],[768,1024]);
  await b(job.imageUrl.slice(4),'GET',undefined,404);
  assert.equal((await a('/try-ons/'+job.jobId,'PATCH',{})).saved,true);
  const account=await a('/auth/register','POST',{name:'Người thử',email:'demo-test@example.com',password:'DemoPassword2026'},201);
  assert.equal(account.user.role,'member');
  assert.equal(account.cart.count,1);
  assert.equal(account.profile.height,165);
  assert.equal((await a('/try-ons')).items[0].jobId,job.jobId);
  assert.equal((await a('/conversations/'+account.conversationId)).messages.length,2);
  await a('/admin/overview','GET',undefined,403);
  assert.equal((await a('/auth/logout','POST')).cart.count,0);
  assert.equal((await a('/auth/login','POST',{email:'demo-test@example.com',password:'DemoPassword2026'})).cart.count,1);
  const admin=await b('/auth/login','POST',{email:'studio@forme.demo',password:'FormeStudio2026!'});
  assert.equal(admin.user.role,'tech_admin');
  assert.equal((await b('/admin/overview')).products,17);

  // Admin thêm sản phẩm mới (RBAC: member -> 403, admin -> 201 + hiện trên catalog)
  const testProdId = 'test-linen-shirt';
  const testImgData = 'data:image/png;base64,' + png.toString('base64');
  const rootDir = fileURLToPath(new URL('../', import.meta.url));
  t.after(async () => {
    unregisterProduct(testProdId);
    await rm(resolve(rootDir, 'frontend/public/images/products', `${testProdId}.webp`), { force: true });
    await rm(resolve(rootDir, 'frontend/public/images/garments', `${testProdId}.png`), { force: true });
    await rm(resolve(rootDir, 'dist/images/products', `${testProdId}.webp`), { force: true });
    await rm(resolve(rootDir, 'dist/images/garments', `${testProdId}.png`), { force: true });
  });
  await a('/admin/products','POST',{id:testProdId,name:'Áo sơ mi Linen Test',price:499000,category:'tops',color:'Trắng',image:testImgData},403);
  const created = await b('/admin/products','POST',{
    id:testProdId,name:'Áo sơ mi Linen Test',price:499000,category:'tops',cut:'shirt',gender:'male',
    color:'Trắng',occasions:['office','casual'],defaultStock:7,image:testImgData,
  },201);
  assert.equal(created.product.id,testProdId);
  assert.equal(created.product.stock.M,7);
  const fetchedProd = await a(`/products/${testProdId}`);
  assert.equal(fetchedProd.product.name,'Áo sơ mi Linen Test');
  assert.equal(fetchedProd.product.gender,'male');

  // Admin sửa sản phẩm hiện có (RBAC: member -> 403, admin -> 200)
  await a(`/admin/products/${testProdId}`, 'PATCH', { name: 'Hack', price: 100000 }, 403);
  const edited = await b(`/admin/products/${testProdId}`, 'PATCH', {
    name: 'Áo sơ mi Linen Đã Sửa', price: 529000, color: 'Be cát',
  }, 200);
  assert.equal(edited.product.name, 'Áo sơ mi Linen Đã Sửa');
  assert.equal(edited.product.price, 529000);
  assert.equal(edited.product.stock.M, 7);
  const refetched = await a(`/products/${testProdId}`);
  assert.equal(refetched.product.name, 'Áo sơ mi Linen Đã Sửa');
  assert.equal(refetched.product.price, 529000);

  // Admin thêm sản phẩm bằng link ảnh URL (.png) -> backend tự tải về, tạo .webp & .png
  const urlProdId = 'test-url-shirt';
  t.after(async () => {
    unregisterProduct(urlProdId);
    await rm(resolve(rootDir, 'frontend/public/images/products', `${urlProdId}.webp`), { force: true });
    await rm(resolve(rootDir, 'frontend/public/images/garments', `${urlProdId}.png`), { force: true });
    await rm(resolve(rootDir, 'dist/images/products', `${urlProdId}.webp`), { force: true });
    await rm(resolve(rootDir, 'dist/images/garments', `${urlProdId}.png`), { force: true });
  });
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url) === 'https://example.com/demo-shirt.png') {
      return new Response(png, { status: 200, headers: { 'Content-Type': 'image/png' } });
    }
    return origFetch(url, init);
  };
  try {
    const fromUrl = await b('/admin/products', 'POST', {
      id: urlProdId, name: 'Áo URL Test', price: 399000, category: 'tops', color: 'Đen',
      image: 'https://example.com/demo-shirt.png',
    }, 201);
    assert.match(fromUrl.product.image, /products\/test-url-shirt\.webp$/);
    assert.match(fromUrl.product.garmentImage, /garments\/test-url-shirt\.png$/);
  } finally {
    globalThis.fetch = origFetch;
  }
});
