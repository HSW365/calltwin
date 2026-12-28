'use strict';
const path=require('node:path');
const express=require('express');
const app=express();
app.use(express.json({limit:'128kb'}));
require('./business-intelligence').mount(app,{brand:'CALLTWIN',token:()=>'',htmlPath:path.join(__dirname,'business-intelligence.html')});
app.get('/',(req,res)=>res.redirect('/business-intelligence'));
app.listen(process.env.PORT||3100,()=>console.log('CALLTWIN Prospect Intelligence listening'));
