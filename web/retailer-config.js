// @ts-check
// Retailer settings: the site, the addresses the lookup uses, the stores it offers, and the words ignored when names are matched.
// To point the app at another retailer, brand, store or distribution centre, add a config here. The lookup (retailer-lookup.js)
// and the item page (retailer-ui.js) read only these fields, so they do not change.
(function(/** @type {any} */ root){
  'use strict';
  const dunelm={
    id:'dunelm',
    label:'Dunelm',
    origin:'https://www.dunelm.com',
    // Product pages are /product/<name-words>-<productId>. The Android app may fetch them after the robots rules allow it.
    productPath:'/product/',
    // Search pages are links for a person to open. robots.txt disallows them to automated clients, so the app never fetches them.
    searchPath:'/search?q=',
    // The public sitemaps list the product pages. The Android app downloads the product sitemaps, which robots.txt allows, and the lookup matches names against them.
    sitemapIndexPath:'/sitemap.xml',
    productSitemapPattern:'^/sitemap/product-\\d+-sitemap\\.xml$',
    indexMaxAgeDays:7,
    defaultStore:{name:'Kingston',id:'0186'},
    stores:[
      {name:'Kingston',id:'0186'},
      {name:'Colliers Wood',id:'0115'},
      {name:'Feltham',id:'0151'},
      {name:'Croydon',id:'0335'},
      {name:'Wandsworth',id:'0189'},
      {name:'Westfield White City',id:'0163'},
    ],
    // Generic joining words dropped from item names before matching. Size, pack and short words are not listed: each one must match a product page.
    stopWords:['and','the','of','with','for','in','a','an','to','by','on','at','from'],
    // How many possible pages to list when a name matches more than one.
    maxCandidates:5,
  };
  // Store brands for the side-menu selector, grouped by what the shop sells so the list works in any town.
  // Only Dunelm has an official lookup; the others name the store being worked in. Names are written as each brand's own website writes them.
  const brands=[
    {label:'Official lookup',names:['Dunelm']},
    {label:'Supermarkets and food',names:["Sainsbury's",'Tesco','Waitrose','Lidl','M&S']},
    {label:'Department stores and home',names:['Fenwick','King Living','La-Z-Boy','Oliver Bonas','ProCook']},
    {label:'Clothes and shoes',names:['Primark','Bershka','Crew Clothing','H&M','Hollister','Hugo Boss',"Levi's",'Mango','Massimo Dutti','New Look','Nike','Phase Eight','Stradivarius','Suit Direct','The North Face','Tommy Hilfiger','Zara']},
    {label:'Health, beauty and jewellery',names:['Accessorize','Boots','Boux Avenue','Goldsmiths','KIKO Milano','Space NK','Swarovski','Vision Express']},
    {label:'Books, toys, music and tech',names:['Apple','Build-A-Bear','HMV','O2','Smiggle','The Entertainer','The Works','Waterstones','WHSmith']},
  ];
  const api={defaults:dunelm,configs:{dunelm},brands};
  if(typeof module!=='undefined')module.exports=api;
  root.RetailerConfig=api;
})(typeof window!=='undefined'?window:globalThis);
