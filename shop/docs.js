const yaml=require('js-yaml'),fs=require('node:fs'),path=require('node:path');const {routes,U,querySchemas}=require('./contract');
const fieldNotes={
 email:'Электронная почта пользователя.', password:'Пароль учётной записи приложения.', full_name:'Имя пользователя.', phone:'Номер телефона в формате +375XXXXXXXXX.', user_id:'UUID пользователя.', is_verified:'Признак подтверждения учётной записи.', expires_in:'Срок действия в секундах.', code:'Одноразовый код подтверждения, код промокода или машинный код ошибки — в зависимости от операции.',
 access_token:'JWT для запросов с заголовком Authorization: Bearer.', refresh_token:'Токен обновления пары токенов.', role:'Роль пользователя в приложении.', id:'UUID объекта.', name:'Название букета.', description:'Описание букета.', assembly_fee:'Стоимость сборки букета в BYN.', composition:'Состав букета по видам цветов.', available_qty:'Количество букетов, доступных к заказу.', final_price:'Расчётная стоимость одного букета в BYN; null, если цену рассчитать нельзя.', markdown_pct:'Уценка в процентах; null, если уценка не рассчитана.', flower:'Название вида цветка.', stems:'Количество стеблей указанного вида.',
 delivery_type:'Способ получения заказа: самовывоз или доставка.', address:'Адрес для курьерской доставки.', promo_code:'Код промокода для заказа.', items:'Позиции заказа.', product_id:'UUID букета.', qty:'Число букетов в позиции.', greeting_card:'Текст открытки.', order_id:'UUID заказа.', status:'Текущий статус заказа.', total_amount:'Итоговая сумма заказа в BYN.', payment_url:'Путь к операции учебной оплаты.', created_at:'Дата и время создания заказа в UTC.', florist_comment:'Комментарий к изменению статуса.', previous_status:'Статус до изменения.', current_status:'Статус после изменения.', flower_name:'Название вида цветка для партии.', unit_price:'Цена одного стебля в BYN.', expires_at:'Дата и время окончания срока годности партии в UTC.', batch_id:'UUID партии.', qty_available:'Доступное количество стеблей в партии.', subtotal:'Сумма до применения промокода в BYN.', discount_pct:'Скидка по промокоду в процентах.', discount_amount:'Сумма скидки в BYN.', final_amount:'Сумма после применения промокода в BYN.',
 success:'Признак успешной обработки запроса.', data:'Результат операции.', error:'Сведения об ошибке.', message:'Пояснение к ошибке.', details:'Ошибки отдельных полей ввода.', field:'Имя поля с ошибкой.', days:'Разница между датами в днях.'
};
function describe(schema){
 if(!schema || typeof schema!=='object')return schema;
 const result={...schema};
 if(schema.properties)result.properties=Object.fromEntries(Object.entries(schema.properties).map(([key,value])=>{
  const child=describe(value); const description=key==='code' && child.description ? child.description : [fieldNotes[key],child.description].filter(Boolean).join(' ');
  return [key,description?{...child,description}:child];
 }));
 if(schema.items)result.items=describe(schema.items);
 return result;
}
const content=schema=>({'application/json':{schema:describe(schema)}});const json=(description,schema)=>({description,content:content(schema)});
const paths={};
for(const [method,url,title,roles,name,status,body,out,codes] of routes){
 const errors={...codes};function add(k,...v){errors[k]=[...new Set([...(errors[k]||[]),...v])];}
 const parameters=[];if(url.includes('{id}')){parameters.push({name:'id',in:'path',required:true,description:'UUID ресурса',schema:U});add(400,'INVALID_UUID');}
 if(name==='products')for(const [name,schema] of Object.entries(querySchemas))parameters.push({name,in:'query',description:{page:'Номер страницы',limit:'Размер страницы',max_price:'Предел цены в BYN',in_stock_only:'Только доступные букеты'}[name],schema});
 if(roles){add(401,'UNAUTHORIZED','TOKEN_EXPIRED');add(403,'INSUFFICIENT_ROLE');if(name==='pay')add(403,'ACCESS_DENIED');}
 if(body){add(400,'VALIDATION_ERROR');add(413,'PAYLOAD_TOO_LARGE');add(415,'UNSUPPORTED_MEDIA_TYPE');}add(429,'TOO_MANY_REQUESTS');add(500,'INTERNAL_ERROR');add(503,'DATABASE_UNAVAILABLE');
 const responses={[status]:json('Успешный ответ',{type:'object',required:['success','data'],properties:{success:{type:'boolean',enum:[true]},data:out}})};
 for(const [k,list] of Object.entries(errors))responses[k]=json(list.join(', '),{type:'object',required:['success','error'],properties:{success:{type:'boolean',enum:[false]},error:{type:'object',required:['code','message'],properties:{code:{type:'string',enum:list,description:'Машинный код ошибки.'},message:{type:'string'}}}}});
 responses[429].headers={'Retry-After':{description:'Секунд до конца окна',schema:{type:'integer'}}};
 const op={summary:title,description:roles?'Роли: '+roles.join(', '):'Публичный метод.',parameters,responses,security:roles?[{BearerAuth:[]}]:[]};
 if(body)op.requestBody={required:true,description:'Content-Type: application/json'+(name==='createOrder'?'; address передаётся только для COURIER.':''),content:content(body)};
 (paths['/api/v1'+url]??={})[method]=op;
}
const str={type:'string'};const date={type:'string',pattern:'^\\d{2}\\.\\d{2}\\.\\d{4}$',description:'Календарная дата ДД.ММ.ГГГГ'};
paths['/api/v1/dates/difference']={post:{summary:'ЛР №3, вариант №12: разница дат',requestBody:{required:true,content:content({type:'object',required:['dateFrom','dateTo'],properties:{dateFrom:date,dateTo:date}})},responses:{200:json('Количество дней',{type:'object',properties:{data:{type:'object',required:['dateFrom','dateTo','days'],properties:{dateFrom:date,dateTo:date,days:{type:'integer'}}}}}),400:json('Ошибка ввода',{type:'object',properties:{error:{type:'object',properties:{code:str,message:str,details:{type:'array',items:{type:'object',properties:{field:str,message:str}}}}}}}),500:json('Внутренняя ошибка',{type:'object',properties:{error:{type:'object',properties:{code:str,message:str}}}})}}};
fs.writeFileSync(path.join(__dirname,'../openapi.yaml'),yaml.dump({openapi:'3.0.3',info:{title:'Магазин цветов — ТРПО ЛР №4',version:'1.0.0',description:'Учебное API. OTP в локальном режиме выводится в консоль; на хостинге доставка OTP не подключена. Для демонстрации созданы подтверждённые учебные аккаунты. Оплата моделируется.'},servers:[{url:'/'}],paths,components:{securitySchemes:{BearerAuth:{type:'http',scheme:'bearer',bearerFormat:'JWT',description:'Access-токен из login или verify'}}}},{noRefs:true,lineWidth:105}));
