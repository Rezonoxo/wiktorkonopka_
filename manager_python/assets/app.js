let state;
let searchValue='';
const $=selector=>document.querySelector(selector);
const note=text=>$('#notice').textContent=text;

async function request(url,options){
	const response=await fetch(url,options);
	const body=response.status===204?null:await response.json();
	if(!response.ok)throw Error(body?.error||'Nie udało się wykonać operacji.');
	return body;
}

function render(){
	const holder=$('#photos');
	holder.replaceChildren();
	const total=state.photos.length;
	const lastTwo=total%100;
	const unit=total===1?'zdjęcie':total%10>=2&&total%10<=4&&(lastTwo<12||lastTwo>14)?'zdjęcia':'zdjęć';
	$('#count').textContent=`${total} ${unit} w galerii`;
	const searchActive=searchValue.length>0;
	const visible=state.photos.filter(photo=>photo.name.toLocaleLowerCase('pl').includes(searchValue));
	if(!visible.length){
		const empty=document.createElement('p');
		empty.className='gallery-empty';
		empty.setAttribute('role','status');
		empty.textContent=searchActive?'Nie znaleziono zdjęć pasujących do wyszukiwania.':'Brak zdjęć w galerii. Dodaj zdjęcia powyżej.';
		holder.append(empty);
	}
	const positions=new Map(state.photos.map((photo,index)=>[photo.name,index]));
	$('#order-tip').hidden=!searchActive;
	visible.forEach(photo=>{
		const realIndex=positions.get(photo.name);
		const item=document.createElement('article');
		item.className='photo';
		item.dataset.name=photo.name;
		const image=document.createElement('img');
		image.src=photo.thumbnail||photo.url;
		image.alt=photo.name;
		image.loading='lazy';
		const title=document.createElement('p');
		title.className='photo-name';
		title.textContent=photo.name;
		const actions=document.createElement('div');
		actions.className='photo-actions';
		const rename=document.createElement('button');
		rename.type='button';
		rename.className='rename';
		rename.textContent='✎';
		rename.title='Zmień nazwę';
		rename.ariaLabel=`Zmień nazwę: ${photo.name}`;
		rename.onclick=()=>renamePhoto(photo.name).catch(error=>note(error.message));
		actions.append(rename);
		const order=document.createElement('div');
		order.className='move-actions';
		const up=document.createElement('button');
		up.type='button';
		up.className='move up';
		up.textContent='↑';
		up.title='Przesuń w górę';
		up.ariaLabel=`Przesuń w górę: ${photo.name}`;
		up.disabled=searchActive||realIndex===0;
		up.onclick=()=>movePhoto(photo.name,'up');
		const down=document.createElement('button');
		down.type='button';
		down.className='move down';
		down.textContent='↓';
		down.title='Przesuń w dół';
		down.ariaLabel=`Przesuń w dół: ${photo.name}`;
		down.disabled=searchActive||realIndex===state.photos.length-1;
		down.onclick=()=>movePhoto(photo.name,'down');
		order.append(up,down);
		actions.append(order);
		const remove=document.createElement('button');
		remove.type='button';
		remove.className='delete';
		remove.textContent='×';
		remove.title='Usuń zdjęcie';
		remove.ariaLabel=`Usuń ${photo.name}`;
		remove.onclick=()=>deletePhoto(photo.name).catch(error=>note(error.message));
		actions.append(remove);
		item.append(image,title,actions);
		holder.append(item);
	});
}

async function movePhoto(name,direction){
	try{
		await request('/api/photo/order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,direction})});
		await load();
	}catch(error){note(error.message)}
}

async function load(){state=await request('/api/state');render()}
async function deletePhoto(name){
	if(!confirm(`Przenieść „${name}” do kosza?`))return;
	await request(`/api/photo/${encodeURIComponent(name)}`,{method:'DELETE'});
	await load();
}
async function renamePhoto(name){
	const extension=name.slice(name.lastIndexOf('.'));
	const current=name.slice(0,-extension.length);
	const requested=prompt('Nowa nazwa zdjęcia (bez rozszerzenia):',current);
	if(requested===null||!requested.trim()||requested.trim()===current)return;
	const result=await request(`/api/photo/${encodeURIComponent(name)}`,{
		method:'PATCH',
		headers:{'Content-Type':'application/json'},
		body:JSON.stringify({name:requested.trim()})
	});
	note(`Zmieniono nazwę na ${result.name}.`);
	await load();
}

async function upload(files){
	if(!files.length)return;
	note('Przesyłanie i przygotowywanie miniatur…');
	try{
		const form=new FormData();
		[...files].forEach(file=>form.append('files',file,file.name));
		const result=await request('/api/upload',{method:'POST',body:form});
		note(`Dodano ${result.added.length} zdjęć${result.rejected.length?`; pominięto ${result.rejected.join(', ')}`:''}.`);
		await load();
	}catch(error){note(error.message)}finally{$('#files').value=''}
}

const zone=$('#dropzone');
['dragenter','dragover'].forEach(type=>zone.addEventListener(type,event=>{event.preventDefault();zone.classList.add('drag')}));
['dragleave','drop'].forEach(type=>zone.addEventListener(type,event=>{event.preventDefault();zone.classList.remove('drag')}));
zone.ondrop=event=>upload(event.dataTransfer.files);
$('#files').onchange=event=>upload(event.target.files);
$('#photo-search').oninput=event=>{
	searchValue=event.target.value.trim().toLocaleLowerCase('pl');
	render();
};
window.addEventListener('pagehide',()=>navigator.sendBeacon('/api/shutdown'));
load().catch(error=>note(error.message));
