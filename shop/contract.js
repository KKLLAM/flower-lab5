const S=(max,extra={})=>({type:'string',minLength:1,maxLength:max,...extra});
const I=(min,max)=>({type:'integer',minimum:min,maximum:max});
const N=(min,max)=>({type:'number',minimum:min,maximum:max,multipleOf:.01});
const O=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const A=(items,minItems=0,maxItems)=>({type:'array',items,minItems,...(maxItems?{maxItems}:{})});
const U=S(36,{format:'uuid'}), email=S(254,{format:'email'}), password=S(64,{minLength:8,format:'password',description:'Не более 72 байт UTF-8 (bcrypt).'}),date=S(30,{format:'date-time',description:'ISO 8601 UTC, с Z.'});
const enumS=(...values)=>({type:'string',enum:values});
const promo=S(32,{pattern:'^[a-zA-Z0-9_-]+$'}), money=N(0,Number.MAX_SAFE_INTEGER/100), state=enumS('NEW','PAID','IN_ASSEMBLY','READY','DELIVERED');
const tokens=O({access_token:S(2048),refresh_token:S(64),expires_in:I(900,900),role:enumS('CLIENT','FLORIST','ADMIN')});
const product=O({id:U,name:S(150),description:S(1000),assembly_fee:money,composition:A(O({flower:S(150),stems:I(1,2147483647)})),available_qty:I(0,Number.MAX_SAFE_INTEGER),final_price:{...money,nullable:true},markdown_pct:{...I(0,30),nullable:true}});
const history=O({order_id:U,status:state,total_amount:money,created_at:date});
const change=O({order_id:U,previous_status:state,current_status:state});
const routes=[
 ['post','/auth/register','Регистрация клиента (OTP в локальном режиме)',null,'register',201,O({email,password,full_name:S(200),phone:S(13,{pattern:'^\\+375[0-9]{9}$'})}),O({user_id:U,is_verified:{type:'boolean'},expires_in:I(600,600)}),{409:['EMAIL_ALREADY_EXISTS']}],
 ['post','/auth/verify','Подтверждение одноразовым кодом',null,'verify',200,O({user_id:U,code:S(6,{pattern:'^[0-9]{6}$',description:'Одноразовый шестизначный код подтверждения.'})}),tokens,{400:['INVALID_OTP_CODE'],404:['USER_NOT_FOUND'],410:['OTP_EXPIRED']}],
 ['post','/auth/login','Вход и получение пары токенов',null,'login',200,O({email,password}),tokens,{401:['INVALID_CREDENTIALS'],403:['EMAIL_NOT_VERIFIED']}],
 ['post','/auth/refresh','Обновление токенов (старый refresh изымается)',null,'refresh',200,O({refresh_token:S(64,{pattern:'^[0-9a-f]{64}$'})}),tokens,{401:['INVALID_REFRESH_TOKEN']}],
 ['get','/products','Каталог, фильтры и пагинация',null,'products',200,null,A(product),{400:['INVALID_QUERY_PARAM'],422:['PAGINATION_LIMIT_EXCEEDED']}],
 ['get','/products/{id}','Карточка букета',null,'product',200,null,product,{404:['PRODUCT_NOT_FOUND']}],
 ['post','/orders','Оформление: FEFO-резерв, цена, промокод', ['CLIENT'],'createOrder',201,O({delivery_type:enumS('COURIER','PICKUP'),address:S(300),promo_code:promo,items:A(O({product_id:U,qty:I(1,100),greeting_card:S(300)},['product_id','qty']),1,20)},['delivery_type','items']),O({order_id:U,status:state,total_amount:money,payment_url:S(200)}),{404:['PRODUCT_NOT_FOUND'],409:['INSUFFICIENT_STOCK'],422:['PROMO_CODE_INVALID']}],
 ['get','/orders/my','История заказов текущего клиента',['CLIENT'],'myOrders',200,null,A(history),{}],
 ['patch','/orders/{id}/status','Смена этапа сборки и доставки',['FLORIST','ADMIN'],'status',200,O({status:enumS('IN_ASSEMBLY','READY','DELIVERED'),florist_comment:S(500)},['status']),change,{404:['ORDER_NOT_FOUND'],409:['INVALID_STATUS_TRANSITION']}],
 ['post','/orders/{id}/pay','Локальное подтверждение оплаты своего заказа',['CLIENT'],'pay',200,null,change,{404:['ORDER_NOT_FOUND'],409:['INVALID_STATUS_TRANSITION']}],
 ['post','/inventory/batches','Приём партии цветов',['ADMIN'],'newBatch',201,O({flower_name:S(150),qty:I(1,1000000),unit_price:N(.01,100000),expires_at:date}),O({batch_id:U,flower_name:S(150),qty_available:I(1,1000000)}),{}],
 ['post','/promo-codes/validate','Проверка промокода без расходования лимита',['CLIENT'],'promo',200,O({code:promo,subtotal:N(0,100000000)}),O({code:promo,discount_pct:I(1,100),discount_amount:money,final_amount:money}),{404:['PROMO_NOT_FOUND'],422:['PROMO_EXPIRED_OR_LIMIT']}],
];
const querySchemas={page:{...I(1,1000000),default:1},limit:{...I(1,100),default:20},max_price:N(0,100000000),in_stock_only:{type:'boolean',default:false}};
module.exports={routes,U,querySchemas};
