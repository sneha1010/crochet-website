require("dotenv").config();
const express=require("express"), Razorpay=require("razorpay"), crypto=require("crypto"), path=require("path");
const app=express(); app.use(express.json()); app.use(express.static(path.join(__dirname,"public")));
const products={"sunflower-1":19900,"sunflower-2":29900}; const orders=new Map();
app.post("/api/create-order",async(req,res)=>{try{
 const {items,customer}=req.body;
 if(!customer?.name||!customer?.email||!customer?.phone||!customer?.address) return res.status(400).json({error:"Complete all delivery details."});
 if(!Array.isArray(items)||!items.length) return res.status(400).json({error:"Cart is empty."});
 const amount=items.reduce((sum,x)=>{if(!products[x.id])throw Error("Invalid product");return sum+products[x.id]*Math.max(1,Math.min(10,Number(x.quantity)||1));},0);
 if(!process.env.RAZORPAY_KEY_ID||!process.env.RAZORPAY_KEY_SECRET)throw Error("Razorpay keys are not configured.");
 const rz=new Razorpay({key_id:process.env.RAZORPAY_KEY_ID,key_secret:process.env.RAZORPAY_KEY_SECRET});
 const order=await rz.orders.create({amount,currency:"INR",receipt:"clg_"+Date.now()}); orders.set(order.id,{customer,items,amount,status:"created"});
 res.json({orderId:order.id,amount:order.amount,currency:order.currency,keyId:process.env.RAZORPAY_KEY_ID});
 }catch(e){res.status(500).json({error:e.message||"Could not create order."});}});
app.post("/api/verify-payment",(req,res)=>{try{
 const {razorpay_order_id,razorpay_payment_id,razorpay_signature}=req.body; if(!orders.has(razorpay_order_id))return res.status(404).json({error:"Order not found."});
 const expected=crypto.createHmac("sha256",process.env.RAZORPAY_KEY_SECRET).update(razorpay_order_id+"|"+razorpay_payment_id).digest("hex");
 if(!crypto.timingSafeEqual(Buffer.from(expected),Buffer.from(razorpay_signature||"")))return res.status(400).json({error:"Payment verification failed."});
 orders.get(razorpay_order_id).status="paid"; res.json({verified:true});
 }catch(e){res.status(400).json({error:"Could not verify payment."});}});
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
app.listen(process.env.PORT||3000,()=>console.log("Store running at http://localhost:"+(process.env.PORT||3000)));