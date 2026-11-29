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
  // Store brands for the side-menu selector. Only Dunelm has an official lookup; the others name the store being worked in.
  // The Kingston shops come from the Bentall Centre store list (bentallcentre.co.uk/stores-2/, read 2026-11-29), named from each store's own website link.
  const brands=[
    {label:'Official lookup',names:['Dunelm']},
    {label:'Supermarkets and high street',names:["Sainsbury's",'M&S','Tesco','Waitrose','Lidl','Primark']},
    {label:'Kingston shops',names:['Accessorize','Apple','Bershka','Boots','Boux Avenue','Build-A-Bear','Crew Clothing','Fenwick','Goldsmiths','H&M','HMV','Hollister','Hugo Boss','KIKO Milano','King Living','La-Z-Boy',"Levi's",'Mango','Massimo Dutti','New Look','Nike','O2','Oliver Bonas','Phase Eight','ProCook','Smiggle','Space NK','Stradivarius','Suit Direct','Swarovski','The Entertainer','The North Face','The Works','Tommy Hilfiger','Vision Express','Waterstones','WHSmith','Zara']},
  ];
  const api={defaults:dunelm,configs:{dunelm},brands};
  if(typeof module!=='undefined')module.exports=api;
  root.RetailerConfig=api;
})(typeof window!=='undefined'?window:globalThis);
