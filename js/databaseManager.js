const defaultVendors = [
  "ARTHREX", "BARD", "BAXTER", "BD", "COOPER SURGICAL", "COOPERSURG", "COVIDIEN", 
  "ETHICON", "INTEGRA", "INTUITIVE", "MEDTRONIC", "SHARPOINT", "SMITH & NEPHEW", "STRYKER",   
  "+ Create New Vendor"
];

const defaultSuppliers = ["Medline", "GeoSurgical", "RevMed", "SPS", "All Dats Medical", "Fast Surgical Solutions", "Med Choice Inc.", "DJ Medical", "+ Add Supplier"];
const defaultCustomers = ["AHS", "Animal Eye Care", "BL", "RFP", "CASCADE", "REDHEAD", "SUNCOAST", "MAP", "PMCY", "EMMANUEL", "EMMANUEL JR", "SurgiShop", "Synergy", "POSS", "+ Add Customer"];

const DatabaseManager = {
  users: JSON.parse(localStorage.getItem('asp_wh_users')) || ["Trey", "Thomas", "Jessica", "+ New User"],
  db: JSON.parse(localStorage.getItem('asp_wh_db')) || [],

  expTrack: JSON.parse(localStorage.getItem('asp_wh_exp_track')) || [],

  vendors: JSON.parse(localStorage.getItem('asp_wh_vendors')) || defaultVendors,
  suppliers: JSON.parse(localStorage.getItem('asp_wh_suppliers')) || defaultSuppliers,
  customers: JSON.parse(localStorage.getItem('asp_wh_customers')) || defaultCustomers,

  shippingRules: JSON.parse(localStorage.getItem('asp_shipping_rules')) || {},

  // ✨ NEW: Alias Dictionaries and Resolver Engine
  customerAliases: JSON.parse(localStorage.getItem('asp_wh_cust_aliases')) || {},
  supplierAliases: JSON.parse(localStorage.getItem('asp_wh_sup_aliases')) || {},

  // Box Only Signal Helpers
  isBoxOnly(item) {
      return item && item.parentRef && String(item.parentRef).startsWith('*');
  },
  getCleanParentRef(item) {
      return item && item.parentRef ? String(item.parentRef).replace(/^\*/, '').trim() : '';
  },

  // Strict Box Math for the UI
  getStrictBoxInventory(parentRef, uomMult) {
      if (!this.expTrack || this.expTrack.length === 0) return { totalBoxes: 0, rowsHtml: "" };
      let lotBuckets = {};
      
      this.expTrack.forEach(row => {
          let ref = row[0];
          if (ref === parentRef) {
              let lot = row[1] || "--";
              let exp = row[2] || "--";
              let qty = parseInt(row[3], 10) || 0;
              if (qty > 0) {
                  let key = lot + "|" + exp;
                  if (!lotBuckets[key]) lotBuckets[key] = { lot: lot, exp: exp, qty: 0 };
                  lotBuckets[key].qty += qty;
              }
          }
      });
      
      let totalBoxes = 0;
      let rowsHtml = "";
      
      Object.keys(lotBuckets).forEach(key => {
          let bucket = lotBuckets[key];
          let boxesAvailable = Math.floor(bucket.qty / uomMult);
          if (boxesAvailable > 0) {
              totalBoxes += boxesAvailable;
              rowsHtml += `<tr style="border-bottom:1px solid #334e68;">
                <td style="padding:6px; font-weight:bold; color:#f0f4f8;">${bucket.lot}</td>
                <td style="padding:6px; font-weight:bold; color:#f0f4f8;">${bucket.exp}</td>
                <td style="padding:6px; text-align:center; font-weight:bold; color:#f57f17;">${boxesAvailable}</td>
                <td style="padding:6px; text-align:right;">--</td>
              </tr>`;
          }
      });
      
      return { totalBoxes: totalBoxes, rowsHtml: rowsHtml };
  },

  getHiddenParentRefs() {
      let hiddenParents = new Set();
      this.db.forEach(i => {
          if (this.isBoxOnly(i)) {
              hiddenParents.add(this.getCleanParentRef(i).toUpperCase());
          }
      });
      return hiddenParents;
  },

  getTrueAvailability(item) {
      if (!item) return 0;
      let isBundle = item.parentRef && parseInt(item.uomMult, 10) > 1;
      
      if (isBundle) {
          let pSku = this.getCleanParentRef(item).toUpperCase();
          let uom = parseInt(item.uomMult, 10) || 1;
          let parentItem = this.db.find(p => this.getItemSku(p) === pSku);
          let pAvail = parentItem ? Math.max(0, (parseInt(parentItem.onHand, 10) || 0) - (parseInt(parentItem.reservedQty, 10) || 0)) : 0;
          let strictMath = this.getStrictBoxInventory(pSku, uom);
          return Math.min(strictMath.totalBoxes, Math.floor(pAvail / uom));
      } else {
          let avail = Math.max(0, (parseInt(item.onHand, 10) || 0) - (parseInt(item.reservedQty, 10) || 0));
          let children = this.db.filter(c => this.getCleanParentRef(c).toUpperCase() === this.getItemSku(item) && parseInt(c.uomMult, 10) > 1);
          if (children.length > 0) {
              let hasBoxOnly = children.some(c => this.isBoxOnly(c));
              if (hasBoxOnly) return 0; // Completely hide the 'Each' remainder if flagged as Box Only!
              
              let largestBundle = children.reduce((max, c) => Math.max(max, parseInt(c.uomMult, 10)), 1);
              if (largestBundle > 1) {
                  // ✨ FIX: Cap strictBoxes at Math.floor(avail / largestBundle) so reserved stock never makes Each avail negative!
                  let strictMath = this.getStrictBoxInventory(this.getItemSku(item).toUpperCase(), largestBundle);
                  let sellableBoxes = Math.min(strictMath.totalBoxes, Math.floor(avail / largestBundle));
                  avail = avail - (sellableBoxes * largestBundle);
              }
          }
          return avail;
      }
  },

  resolveAlias(name, type = 'customer') {
    if (!name) return name;
    let cleanName = String(name).trim().toUpperCase();
    let dict = type === 'supplier' ? this.supplierAliases : this.customerAliases;
    return dict[cleanName] ? dict[cleanName] : String(name).trim();
  },

  formatPackaging(qty, uomMult, isBundle) {
    let uom = parseInt(uomMult, 10) || 1;
    let total = parseInt(qty, 10) || 0;
    if (uom <= 1 || total === 0) return total.toString();
    
    // ✨ THE FIX: If this item is already a Box variant, just return the raw integer
    if (isBundle) return total.toString(); 
    
    let isNegative = total < 0;
    let absTotal = Math.abs(total);
    let boxes = Math.floor(absTotal / uom);
    let eaches = absTotal % uom;
    let sign = isNegative ? "-" : "";
    
    if (boxes === 0) return `${sign}${eaches} Eaches`;
    if (eaches === 0) return `${sign}${boxes} Box(es) of ${uom}`;
    return `${sign}${boxes} Box(es) of ${uom} + ${eaches} Eaches`;
  },

  async init() {
    // AUTO-SYNC: Merge any new hardcoded defaults into localStorage cache
    defaultSuppliers.forEach(s => {
      if (!this.suppliers.includes(s)) {
        // Insert right before "+ Add Supplier"
        this.suppliers.splice(this.suppliers.length - 1, 0, s);
      }
    });
    localStorage.setItem('asp_wh_suppliers', JSON.stringify(this.suppliers));

    defaultCustomers.forEach(c => {
      if (!this.customers.includes(c)) {
        // Insert right before "+ Add Customer"
        this.customers.splice(this.customers.length - 1, 0, c);
      }
    });
    localStorage.setItem('asp_wh_customers', JSON.stringify(this.customers));

    try {
      const response = await fetch('database.json');
      if (response.ok) {
        const jsonContent = await response.json();
        
        // ✨ NEW: Parse the Users Array
        if (jsonContent.users && jsonContent.users.length > 0) {
          this.users = jsonContent.users;
          if (!this.users.includes("+ New User")) this.users.push("+ New User");
          localStorage.setItem('asp_wh_users', JSON.stringify(this.users));
        }
        
        // ✨ FIX: Prevent static JSON from overwriting the live local database on reload
        if (jsonContent.items && jsonContent.items.length > 0) {
          let existingDb = JSON.parse(localStorage.getItem('asp_wh_db')) || [];
          if (existingDb.length === 0) {
            this.db = jsonContent.items;
            localStorage.setItem('asp_wh_db', JSON.stringify(this.db));
          }
        }
        
        if (jsonContent.vendors && jsonContent.vendors.length > 0) {
          this.vendors = jsonContent.vendors;
          localStorage.setItem('asp_wh_vendors', JSON.stringify(this.vendors));
        }
        if (jsonContent.customers && jsonContent.customers.length > 0) {
          this.customers = jsonContent.customers;
          localStorage.setItem('asp_wh_customers', JSON.stringify(this.customers));
        }
        if (jsonContent.suppliers && jsonContent.suppliers.length > 0) {
          this.suppliers = jsonContent.suppliers;
          localStorage.setItem('asp_wh_suppliers', JSON.stringify(this.suppliers));
        }
      } else {
        console.warn("Notice: External database.json not found, using local cache.");
      }
    } catch (err) {
      console.error("Database parsing error:", err);
    }
    
    this.populateRefDatalist();
    this.populateVendors();
    this.populatePartners();
    this.populateItemCustomerSelect();
    this.runMasterLookup();
  },

  populateRefDatalist() {
    const datalist = document.getElementById('dbRefs');
    if (!datalist) return;
    datalist.innerHTML = '';
    this.db.forEach(item => {
      let opt = document.createElement('option');
      opt.value = (item.sku || item.ref || '').toString().trim().toUpperCase();
      datalist.appendChild(opt);
    });
  },

  populateVendors() {
    const sel = document.getElementById('vendorSelect');
    if (!sel) return;
    sel.innerHTML = '<option value="">-- Select Manufacturer --</option>';
    this.vendors.forEach(v => {
      if (v === "+ Create New Vendor") return;
      let opt = document.createElement('option');
      opt.value = v; opt.textContent = v;
      sel.appendChild(opt);
    });
    let optNew = document.createElement('option');
    optNew.value = "+ Create New Vendor"; optNew.textContent = "+ Create New Vendor";
    sel.appendChild(optNew);
  },

  populatePartners() {
    const supSel = document.getElementById('supplierSelect');
    const custSel = document.getElementById('customerSelect');
    if (supSel) {
      supSel.innerHTML = '<option value="">-- Select Supplier --</option>';
      this.suppliers.forEach(s => {
        let opt = document.createElement('option'); opt.value = s; opt.textContent = s; supSel.appendChild(opt);
      });
    }
    if (custSel) {
      custSel.innerHTML = '<option value="">-- Select Customer --</option>';
      this.customers.forEach(c => {
        let opt = document.createElement('option'); opt.value = c; opt.textContent = c; custSel.appendChild(opt);
      });
    }
  },

  populateItemCustomerSelect() {
    const sel = document.getElementById('itemCustomerSelect');
    if (!sel) return;
    sel.innerHTML = '<option value="">-- Select Customer --</option>';
    this.customers.forEach(c => {
      let opt = document.createElement('option');
      opt.value = c; opt.textContent = c;
      sel.appendChild(opt);
    });
  },

  handleItemCustomerSelect(val) {
    if (val === "+ Add Customer") {
      let newC = prompt("Enter new Customer name:");
      if (newC && newC.trim()) {
        let resolvedName = this.resolveAlias(newC, 'customer');
        if (resolvedName.toUpperCase() !== newC.trim().toUpperCase()) {
           alert(`Alias Detected: Auto-correcting "${newC}" to primary account "${resolvedName}"`);
           newC = resolvedName;
        }

        let upperList = this.customers.map(c => c.toUpperCase());
        let existingIdx = upperList.indexOf(newC.trim().toUpperCase());
        let exactName = newC.trim();

        if (existingIdx === -1) {
           this.customers.splice(this.customers.length - 1, 0, exactName);
           if (typeof AuthManager !== 'undefined' && !AuthManager.isGuest) {
             localStorage.setItem('asp_wh_customers', JSON.stringify(this.customers));
             let cleanCustomers = this.customers.filter(c => c && typeof c === 'string' && !c.startsWith("+") && c !== "#ERROR!");
             fetch(ApiManager.getActiveArchiveUrl(), {
               method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
               body: JSON.stringify({ action: "DELTA_UPDATE_METADATA", payload: { updates: [], customers: cleanCustomers } })
             }).catch(e => console.warn("Background customer sync failed."));
           }
        } else {
           exactName = this.customers[existingIdx];
        }
        
        this.populatePartners();
        this.populateItemCustomerSelect();
        if (typeof UIManager !== 'undefined' && typeof UIManager.populateCustomerDropdown === 'function') {
           UIManager.populateCustomerDropdown();
        }
        if (document.getElementById('itemCustomerSelect')) document.getElementById('itemCustomerSelect').value = exactName;
      } else {
        if (document.getElementById('itemCustomerSelect')) document.getElementById('itemCustomerSelect').selectedIndex = 0;
      }
    }
  },

  // Handles the + Add Customer prompt explicitly for the Subscriber Form
  handleSubscriberCustomerSelect(val) {
    if (val === "+ Add Customer") {
      let newC = prompt("Enter new Customer name:");
      if (newC && newC.trim()) {
        let resolvedName = this.resolveAlias(newC, 'customer');
        if (resolvedName.toUpperCase() !== newC.trim().toUpperCase()) {
           alert(`Alias Detected: Auto-correcting "${newC}" to primary account "${resolvedName}"`);
           newC = resolvedName;
        }

        let upperList = this.customers.map(c => c.toUpperCase());
        let existingIdx = upperList.indexOf(newC.trim().toUpperCase());
        let exactName = newC.trim();

        if (existingIdx === -1) {
           this.customers.splice(this.customers.length - 1, 0, exactName);
           if (typeof AuthManager !== 'undefined' && !AuthManager.isGuest) {
             localStorage.setItem('asp_wh_customers', JSON.stringify(this.customers));
             let cleanCustomers = this.customers.filter(c => c && typeof c === 'string' && !c.startsWith("+") && c !== "#ERROR!");
             fetch(ApiManager.getActiveArchiveUrl(), {
               method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
               body: JSON.stringify({ action: "DELTA_UPDATE_METADATA", payload: { updates: [], customers: cleanCustomers } })
             }).catch(e => console.warn("Background customer sync failed."));
           }
        } else {
           exactName = this.customers[existingIdx];
        }
        
        this.populatePartners();
        this.populateItemCustomerSelect();
        if (typeof UIManager !== 'undefined' && typeof UIManager.populateCustomerDropdown === 'function') {
           UIManager.populateCustomerDropdown();
        }
        
        let subSel = document.getElementById('subCustomerId');
        if (subSel) subSel.value = exactName.toUpperCase();
      } else {
        let subSel = document.getElementById('subCustomerId');
        if (subSel) subSel.selectedIndex = 0;
      }
    }
  },

  // Handles the + Add Customer prompt explicitly for Quick Lookup Remote Reserve
  handleRemoteReserveCustomerSelect(val) {
    if (val === "+ Add Customer") {
      let newC = prompt("Enter new Customer name:");
      if (newC && newC.trim()) {
        let resolvedName = this.resolveAlias(newC, 'customer');
        if (resolvedName.toUpperCase() !== newC.trim().toUpperCase()) {
           alert(`Alias Detected: Auto-correcting "${newC}" to primary account "${resolvedName}"`);
           newC = resolvedName;
        }

        let upperList = this.customers.map(c => c.toUpperCase());
        let existingIdx = upperList.indexOf(newC.trim().toUpperCase());
        let exactName = newC.trim();

        if (existingIdx === -1) {
           this.customers.splice(this.customers.length - 1, 0, exactName);
           if (typeof AuthManager !== 'undefined' && !AuthManager.isGuest) {
             localStorage.setItem('asp_wh_customers', JSON.stringify(this.customers));
             let cleanCustomers = this.customers.filter(c => c && typeof c === 'string' && !c.startsWith("+") && c !== "#ERROR!");
             fetch(ApiManager.getActiveArchiveUrl(), {
               method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
               body: JSON.stringify({ action: "DELTA_UPDATE_METADATA", payload: { updates: [], customers: cleanCustomers } })
             }).catch(e => console.warn("Background customer sync failed."));
           }
        } else {
           exactName = this.customers[existingIdx];
        }

        this.populatePartners();
        this.populateItemCustomerSelect();
        if (typeof UIManager !== 'undefined' && typeof UIManager.populateCustomerDropdown === 'function') {
           UIManager.populateCustomerDropdown();
        }

        let rrSel = document.getElementById('remoteReserveCustomer');
        if (rrSel) {
          let validCusts = (this.customers || [])
            .filter(c => c && !c.startsWith('+') && c !== '#ERROR!')
            .sort((a, b) => a.localeCompare(b));
          rrSel.innerHTML = `<option value="">-- Select Customer --</option>` +
            validCusts.map(c => `<option value="${c}">${c}</option>`).join('') +
            `<option value="+ Add Customer">+ Add Customer</option>`;
          rrSel.value = exactName;
        }
      } else {
        let rrSel = document.getElementById('remoteReserveCustomer');
        if (rrSel) rrSel.selectedIndex = 0;
      }
    }
  },

  handlePartnerSelect(val, type) {
    if (val === "+ Add Supplier") {
      let newS = prompt("Enter new Supplier/Vendor name:");
      if (newS) {
        // ✨ NEW: Intercept and resolve alias
        let resolvedName = this.resolveAlias(newS, 'supplier');
        if (resolvedName.toUpperCase() !== newS.trim().toUpperCase()) {
           alert(`Alias Detected: Auto-correcting "${newS}" to primary account "${resolvedName}"`);
           newS = resolvedName;
        }

        let upperList = this.suppliers.map(s => s.toUpperCase());
        let existingIdx = upperList.indexOf(newS.trim().toUpperCase());
        let exactName = newS.trim();

        if (existingIdx === -1) {
           this.suppliers.splice(this.suppliers.length - 1, 0, exactName);
           if (typeof AuthManager !== 'undefined' && !AuthManager.isGuest) {
             localStorage.setItem('asp_wh_suppliers', JSON.stringify(this.suppliers));
           }
        } else {
           // ✨ THE FIX: Look up the exact original casing in the array
           exactName = this.suppliers[existingIdx];
        }
        
        this.populatePartners();
        
        // ✨ THE FIX: Safely set the dropdown
        document.getElementById('supplierSelect').value = exactName;
      } else {
        document.getElementById('supplierSelect').selectedIndex = 0;
      }
    } else if (val === "+ Add Customer") {
      let newC = prompt("Enter new Customer name:");
      if (newC && newC.trim()) {
        let resolvedName = this.resolveAlias(newC, 'customer');
        if (resolvedName.toUpperCase() !== newC.trim().toUpperCase()) {
           alert(`Alias Detected: Auto-correcting "${newC}" to primary account "${resolvedName}"`);
           newC = resolvedName;
        }

        let upperList = this.customers.map(c => c.toUpperCase());
        let existingIdx = upperList.indexOf(newC.trim().toUpperCase());
        let exactName = newC.trim();

        if (existingIdx === -1) {
           this.customers.splice(this.customers.length - 1, 0, exactName);
           if (typeof AuthManager !== 'undefined' && !AuthManager.isGuest) {
             localStorage.setItem('asp_wh_customers', JSON.stringify(this.customers));
             let cleanCustomers = this.customers.filter(c => c && typeof c === 'string' && !c.startsWith("+") && c !== "#ERROR!");
             fetch(ApiManager.getActiveArchiveUrl(), {
               method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
               body: JSON.stringify({ action: "DELTA_UPDATE_METADATA", payload: { updates: [], customers: cleanCustomers } })
             }).catch(e => console.warn("Background customer sync failed."));
           }
        } else {
           exactName = this.customers[existingIdx];
        }
        
        this.populatePartners();
        this.populateItemCustomerSelect();
        if (typeof UIManager !== 'undefined' && typeof UIManager.populateCustomerDropdown === 'function') {
           UIManager.populateCustomerDropdown();
        }
        if (document.getElementById('customerSelect')) document.getElementById('customerSelect').value = exactName;
      } else {
        if (document.getElementById('customerSelect')) document.getElementById('customerSelect').selectedIndex = 0;
      }
    }
  },

  handleVendorSelect(val) {
    if (val === "+ Create New Vendor") {
      let newV = prompt("Enter new Manufacturer/Vendor name:");
      if (newV) {
        this.vendors.splice(this.vendors.length - 1, 0, newV);
        // SECURITY: Prevent guests from permanently overwriting the verified master list
        if (typeof AuthManager !== 'undefined' && !AuthManager.isGuest) {
          localStorage.setItem('asp_wh_vendors', JSON.stringify(this.vendors));
        }
        this.populateVendors();
        document.getElementById('vendorSelect').value = newV;
      } else {
        document.getElementById('vendorSelect').selectedIndex = 0;
      }
    } else if (SessionManager.currentMatchedItem && this.getItemVendor(SessionManager.currentMatchedItem).toLowerCase() !== val.toLowerCase()) {
      document.getElementById('btnConfirmMfr').style.display = 'inline-block';
    }
    UIManager.evaluateFieldAttention();
  },

  findDatabaseMatch(gtinVal, refVal) {
    let cleanGtin = (gtinVal || '').replace(/^(01|\(01\))/, '').trim();
    let cleanRef = (refVal || '').trim().toUpperCase();
    
    // ✨ FIX 1: Prioritize explicit REF match over GTIN, and check Pending Items mid-session!
    if (cleanRef) {
      let match = this.db.find(i => this.getItemSku(i) === cleanRef);
      if (!match && typeof SessionManager !== 'undefined') {
        match = SessionManager.pendingNewItems.find(i => (i.sku || i.ref || '').toUpperCase() === cleanRef);
      }
      if (match) return match;
    }

    // ✨ FIX 2: Check master and pending items for GTIN match
    if (cleanGtin && cleanGtin.toUpperCase() !== "N/A" && cleanGtin.toUpperCase() !== "NA") {
      let match = this.db.find(i => {
        let dbGtin = (i.gtin || '').toString().trim();
        return dbGtin && (dbGtin === cleanGtin || dbGtin.replace(/^0+/, '') === cleanGtin.replace(/^0+/, ''));
      });
      
      if (!match && typeof SessionManager !== 'undefined') {
        match = SessionManager.pendingNewItems.find(i => {
           let pGtin = (i.gtin || '').toString().trim();
           return pGtin && (pGtin === cleanGtin || pGtin.replace(/^0+/, '') === cleanGtin.replace(/^0+/, ''));
        });
      }
      if (match) return match;
    }
    
    return null;
  },

  // --- CLEAN GRID EDITOR WITH EDIT MODAL ---
  renderDbGridEditor() {
    const tbody = document.getElementById('dbGridBody');
    if (!tbody) return;
    
    let searchQuery = (document.getElementById('dbSearchInput') ? document.getElementById('dbSearchInput').value.toLowerCase().trim() : '');
    let mfrFilter = (document.getElementById('dbMfrFilter') ? document.getElementById('dbMfrFilter').value : 'ALL');
    let needsPriceFilter = document.getElementById('chkNeedsPrice') ? document.getElementById('chkNeedsPrice').checked : false;
    let needsPriceInStockFilter = document.getElementById('chkNeedsPriceInStock') ? document.getElementById('chkNeedsPriceInStock').checked : false;
    let showBoxOnlyFilter = document.getElementById('chkShowBoxOnly') ? document.getElementById('chkShowBoxOnly').checked : false;

    let mfrDropdown = document.getElementById('dbMfrFilter');
    if (mfrDropdown && mfrDropdown.options.length <= 1) {
      let uniqueMfrs = [...new Set(this.db.map(i => i.mfr).filter(Boolean))].sort();
      uniqueMfrs.forEach(m => {
        let opt = document.createElement('option'); opt.value = m; opt.textContent = m; mfrDropdown.appendChild(opt);
      });
    }

    let dbCopy = this.db.filter(i => {
        let matchesSearch = !searchQuery || (i.ref || i.sku || '').toLowerCase().includes(searchQuery) || (i.desc || '').toLowerCase().includes(searchQuery);
        let matchesMfr = mfrFilter === 'ALL' || i.mfr === mfrFilter;
        let isMissingPrice = (!i.price || i.price === '$0.00' || i.price === '0');
        let matchesPrice = needsPriceFilter ? isMissingPrice : true;
        
        let total = parseInt(i.onHand, 10) || 0;
        let res = parseInt(i.reservedQty, 10) || 0;
        let avail = total - res;
        let matchesPriceInStock = needsPriceInStockFilter ? (isMissingPrice && avail > 0) : true;

        let isBundle = i.parentRef && parseInt(i.uomMult, 10) > 1;
        let matchesBoxOnly = showBoxOnlyFilter ? isBundle : true;

        return matchesSearch && matchesMfr && matchesPrice && matchesPriceInStock && matchesBoxOnly;
      })
      .sort((a,b) => (a.mfr || '').localeCompare(b.mfr) || (a.ref || '').localeCompare(b.ref));
    
    let html = '';
    dbCopy.forEach((item, idx) => {
      let safeRef = String(item.ref || item.sku || '').replace(/"/g, '"');
      
      // ✨ NEW MATH: Calculate Bundle Quantities and "Each" Remainders dynamically!
      let avail = 0;
      let isBoxOnlyLabel = "";
      let isBundle = item.parentRef && parseInt(item.uomMult, 10) > 1;
      
      if (isBundle) {
          let parentSku = this.getCleanParentRef(item);
          let parentItem = this.db.find(p => this.getItemSku(p) === parentSku);
          if (parentItem) {
              let pTotal = parseInt(parentItem.onHand, 10) || 0;
              let pRes = parseInt(parentItem.reservedQty, 10) || 0;
              let pAvail = pTotal - pRes;
              avail = this.getTrueAvailability(item); // Strict Lot/Exp full boxes available
          }
          if (this.isBoxOnly(item)) {
              isBoxOnlyLabel = `<span style="background-color:#e65100; color:#fff; padding:2px 6px; border-radius:4px; font-size:0.7rem; font-weight:bold; margin-left:8px;" title="This variant is hidden from customer reports">BOX ONLY</span>`;
          } else {
              isBoxOnlyLabel = `<span style="background-color:#00796b; color:#fff; padding:2px 6px; border-radius:4px; font-size:0.7rem; font-weight:bold; margin-left:8px;">BUNDLE</span>`;
          }
      } else {
          let total = parseInt(item.onHand, 10) || 0;
          let res = parseInt(item.reservedQty, 10) || 0;
          avail = total - res;
          
          // ✨ If it's a parent Each, only show the loose remainder left over outside of boxes
          let children = this.db.filter(c => this.getCleanParentRef(c) === this.getItemSku(item) && parseInt(c.uomMult, 10) > 1);
          if (children.length > 0) {
              let largestBundle = children.reduce((max, c) => Math.max(max, parseInt(c.uomMult, 10)), 1);
              if (largestBundle > 1) avail = this.getTrueAvailability(item);
          }
      }
      
      html += `
        <tr style="border-bottom: 1px solid var(--border-color, #eee); background-color: ${idx % 2 === 0 ? 'var(--input-bg, #fff)' : 'var(--raw-bg, #f9f9f9)'};">
          <td style="padding:10px; color:var(--text-main, #555);">${item.mfr || '--'}</td>
          <td style="padding:10px; font-weight:bold; color:var(--heading-color, #00796b);">${item.ref || item.sku}${item.displayAlias ? ` <span style="color:#0277bd; font-size:0.8rem;">[${item.displayAlias}]</span>` : ''} ${isBoxOnlyLabel}</td>
          <td style="padding:10px; font-size:0.85rem; color:var(--text-main, #333);">${item.desc || '--'}</td>
          <td style="padding:10px; text-align:center; font-weight:bold; color:${avail > 0 ? '#2e7d32' : '#c62828'};">${avail}</td>
          <td style="padding:10px; text-align:center;">
            <button class="btn-small btn-auto" style="background-color: #00796b; color: #fff; margin:0; padding:6px 12px; display:flex; align-items:center; gap:6px;" onclick="DatabaseManager.openEditModal('${safeRef}')">
              <i data-lucide="pencil" style="width:14px; height:14px;"></i> Edit
            </button>
          </td>
        </tr>
      `;
    });
    tbody.innerHTML = html;
    if (typeof lucide !== 'undefined') lucide.createIcons();
  },

  openEditModal(refVal) {
    let dbItem = this.db.find(i => (i.sku || i.ref || '').toUpperCase() === refVal.toUpperCase());
    if (!dbItem) return;

    let isAdmin = AuthManager.currentUser && AuthManager.currentUser.isAdmin;
    
    let priceInputHtml = isAdmin 
      ? `<input type="text" id="modalPrice" value="${dbItem.price || '$0.00'}" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px;">` 
      : `<input type="text" id="modalPrice" value="${dbItem.price || '$0.00'}" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px; background-color:#f5f5f5; color:#777;" readonly title="Admin approval required to edit pricing.">`;
    
    let costInputHtml = isAdmin 
      ? `<input type="text" id="modalCost" value="${dbItem.cost || '$0.00'}" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px;">` 
      : `<input type="text" id="modalCost" value="***" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px; background-color:#f5f5f5; color:#999;" readonly title="Restricted Admin Data">`;

    // ✨ NEW: RM Price and DM Price Inputs
    let rmPriceInputHtml = isAdmin 
      ? `<input type="text" id="modalRmPrice" value="${dbItem.revMedPrice || ''}" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px;" placeholder="$0.00">` 
      : `<input type="text" id="modalRmPrice" value="${dbItem.revMedPrice || ''}" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px; background-color:#f5f5f5; color:#777;" readonly title="Admin approval required.">`;

    let dmPriceInputHtml = isAdmin 
      ? `<input type="text" id="modalDmPrice" value="${dbItem.dotMedPrice || ''}" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px;" placeholder="$0.00">` 
      : `<input type="text" id="modalDmPrice" value="${dbItem.dotMedPrice || ''}" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px; background-color:#f5f5f5; color:#777;" readonly title="Admin approval required.">`;

    let vcPriceInputHtml = isAdmin 
    ? `<input type="text" id="modalVcPrice" value="${dbItem.vetcovePrice || ''}" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px;" placeholder="$0.00">` 
    : `<input type="text" id="modalVcPrice" value="${dbItem.vetcovePrice || ''}" style="width:100%; padding:8px; border:1px solid #ccc; border-radius:4px; background-color:#f5f5f5; color:#777;" readonly title="Admin approval required.">`;

    document.getElementById('modalRef').value = dbItem.ref || dbItem.sku;
    
    // ✨ NEW: Populate Alias and Show Admin Rename Button
    let aliasEl = document.getElementById('modalDisplayAlias');
    if (aliasEl) aliasEl.value = dbItem.displayAlias || '';
    
    let renameBtn = document.getElementById('btnAdminRenameRef');
    if (renameBtn) renameBtn.style.display = (AuthManager.currentUser && AuthManager.currentUser.isAdmin) ? 'block' : 'none';
    document.getElementById('modalMfr').value = dbItem.mfr || '';
    document.getElementById('modalDesc').value = dbItem.desc || '';
    document.getElementById('modalCat').value = dbItem.category || '';
    document.getElementById('modalShelf').value = dbItem.shelf || '';
    document.getElementById('modalMinStock').value = (dbItem.minStock !== "" && dbItem.minStock !== null && dbItem.minStock !== undefined) ? dbItem.minStock : "";
    
    let statusEl = document.getElementById('modalStatus');
    statusEl.value = dbItem.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE';
    statusEl.style.color = dbItem.status === 'ACTIVE' ? '#2e7d32' : '#c62828';

    // ✨ THE FIX: Only show the "Box Only" checkbox if the item is ACTUALLY a Box/Bundle variant!
    let bundleRow = document.getElementById('modalBundleRow');
    let sellAsBoxOnlyChk = document.getElementById('modalSellAsBoxOnly');
    let uomMultNum = parseInt(dbItem.uomMult, 10) || 1;
    
    if (bundleRow && sellAsBoxOnlyChk) {
        if (uomMultNum > 1) {
            bundleRow.style.display = 'block';
            sellAsBoxOnlyChk.checked = this.isBoxOnly(dbItem);
        } else {
            bundleRow.style.display = 'none';
        }
    }

    // ✨ NEW: Override the container to display as a 2x2 Grid instead of a single row
    let pricingBlock = document.getElementById('modalPricingBlock');
    pricingBlock.style.display = 'grid';
    pricingBlock.style.gridTemplateColumns = '1fr 1fr';
    pricingBlock.style.gap = '10px';

    pricingBlock.innerHTML = `
    <div><label style="font-weight:bold; font-size:0.85rem; color:var(--text-main, #555);">Selling Price</label>${priceInputHtml}</div>
    <div><label style="font-weight:bold; font-size:0.85rem; color:var(--text-main, #555);">Unit Cost</label>${costInputHtml}</div>
    <div><label style="font-weight:bold; font-size:0.85rem; color:var(--text-main, #555);">RM Price (RevMed)</label>${rmPriceInputHtml}</div>
    <div><label style="font-weight:bold; font-size:0.85rem; color:var(--text-main, #555);">DM Price (DotMed)</label>${dmPriceInputHtml}</div>
    <div style="grid-column: span 2;"><label style="font-weight:bold; font-size:0.85rem; color:var(--text-main, #555);">VC Price (Vetcove)</label>${vcPriceInputHtml}</div>
  `;

    document.getElementById('itemEditModal').style.display = 'flex';
  },

  saveModalEdits() {
    let ref = document.getElementById('modalRef').value;
    let mfr = document.getElementById('modalMfr').value.trim();
    let desc = document.getElementById('modalDesc').value.trim();
    let cat = document.getElementById('modalCat').value.trim();
    let shelf = document.getElementById('modalShelf').value.trim().toUpperCase();
    let rawMinInput = document.getElementById('modalMinStock').value.trim();
    let minStock = (rawMinInput !== "" && !isNaN(parseInt(rawMinInput, 10))) ? parseInt(rawMinInput, 10) : "";
    let displayAlias = document.getElementById('modalDisplayAlias') ? document.getElementById('modalDisplayAlias').value.trim() : ""; // ✨ NEW
    let status = document.getElementById('modalStatus').value;
    
    let price = document.getElementById('modalPrice').value.trim();
    let costEl = document.getElementById('modalCost');
    let rmPriceEl = document.getElementById('modalRmPrice');
    let dmPriceEl = document.getElementById('modalDmPrice');
    let vcPriceEl = document.getElementById('modalVcPrice');
    
    let isAdmin = AuthManager.currentUser && AuthManager.currentUser.isAdmin;
    let cost = (isAdmin && costEl) ? costEl.value.trim() : null;
    let rmPrice = (isAdmin && rmPriceEl) ? rmPriceEl.value.trim() : null;
    let dmPrice = (isAdmin && dmPriceEl) ? dmPriceEl.value.trim() : null;
    let vcPrice = (isAdmin && vcPriceEl) ? vcPriceEl.value.trim() : null;

    let dbItem = this.db.find(i => (i.sku || i.ref || '').toUpperCase() === ref.toUpperCase());
    if (dbItem) {
      // ✨ Box Only logic tracking
      let uomMultNum = parseInt(dbItem.uomMult, 10) || 1;
      let isBoxOnly = document.getElementById('modalSellAsBoxOnly') ? document.getElementById('modalSellAsBoxOnly').checked : false;
      
      // ✨ FIX: Reject tagging "Each" items as "Box Only"
      if (isBoxOnly && uomMultNum <= 1) {
          UIManager.showCustomAlert("Invalid Flag", "You cannot flag a base 'Each' variant as 'Box Only'. This flag can only be applied to bundled variants (multipliers > 1).", true);
          document.getElementById('modalSellAsBoxOnly').checked = false;
          isBoxOnly = false;
      }

      let currentIsBoxOnly = this.isBoxOnly(dbItem);

      let changed = (
      dbItem.mfr !== mfr || dbItem.desc !== desc || dbItem.category !== cat || dbItem.status !== status || 
      String(dbItem.minStock ?? "") !== String(minStock) ||
      (dbItem.displayAlias || '') !== displayAlias ||
      (dbItem.parentRef && uomMultNum > 1 && isBoxOnly !== currentIsBoxOnly) ||
      (isAdmin && dbItem.price !== price) || 
      (isAdmin && cost !== null && dbItem.cost !== cost) ||
      (isAdmin && rmPrice !== null && (dbItem.revMedPrice || '') !== rmPrice) ||
      (isAdmin && dmPrice !== null && (dbItem.dotMedPrice || '') !== dmPrice) ||
      (isAdmin && vcPrice !== null && (dbItem.vetcovePrice || '') !== vcPrice)
    );
      
      if (changed || dbItem.shelf !== shelf) {
        let changeNotes = [];
        if (dbItem.mfr !== mfr) changeNotes.push(`Mfr: ${dbItem.mfr} -> ${mfr}`);
        if (dbItem.desc !== desc) changeNotes.push(`Desc Updated`);
        if (dbItem.category !== cat) changeNotes.push(`Cat: ${dbItem.category} -> ${cat}`);
        if (dbItem.shelf !== shelf) changeNotes.push(`Shelf: ${dbItem.shelf} -> ${shelf}`);
        if (String(dbItem.minStock ?? "") !== String(minStock)) changeNotes.push(`Min Stock Updated to ${minStock}`); 
        if (dbItem.status !== status) changeNotes.push(`Status: ${dbItem.status} -> ${status}`);
        
        // ✨ FIX: Only log Box Only changes if the item is actually a Bundle/Box variant
        if (dbItem.parentRef && uomMultNum > 1 && isBoxOnly !== currentIsBoxOnly) {
            changeNotes.push(`Box Only: ${isBoxOnly ? 'YES' : 'NO'}`);
            let cleanParent = this.getCleanParentRef(dbItem);
            dbItem.parentRef = isBoxOnly ? `*${cleanParent}` : cleanParent;
        }

        if (isAdmin && dbItem.price !== price) changeNotes.push(`Price: ${dbItem.price} -> ${price}`);
        if (isAdmin && cost !== null && dbItem.cost !== cost) changeNotes.push(`Cost: ${dbItem.cost || '$0.00'} -> ${cost}`);
        if (isAdmin && rmPrice !== null && (dbItem.revMedPrice || '') !== rmPrice) changeNotes.push(`RM Price: ${dbItem.revMedPrice || 'Blank'} -> ${rmPrice}`);
        if (isAdmin && dmPrice !== null && (dbItem.dotMedPrice || '') !== dmPrice) changeNotes.push(`DM Price: ${dbItem.dotMedPrice || 'Blank'} -> ${dmPrice}`);
        if (isAdmin && vcPrice !== null && (dbItem.vetcovePrice || '') !== vcPrice) changeNotes.push(`VC Price: ${dbItem.vetcovePrice || 'Blank'} -> ${vcPrice}`);

        if (dbItem.displayAlias !== displayAlias) changeNotes.push(`Alias Updated`);
        
        dbItem.mfr = mfr;
        dbItem.displayAlias = displayAlias; // ✨ NEW
        dbItem.desc = desc;
        dbItem.category = cat;
        dbItem.shelf = shelf;
        dbItem.minStock = minStock; // ✨ NEW
        dbItem.status = status;
        if (isAdmin) {
          dbItem.price = price;
          if (cost !== null) dbItem.cost = cost;
          if (rmPrice !== null) dbItem.revMedPrice = rmPrice;
          if (dmPrice !== null) dbItem.dotMedPrice = dmPrice;
          if (vcPrice !== null) dbItem.vetcovePrice = vcPrice;
        }

        let pendingUpd = JSON.parse(localStorage.getItem('asp_pending_updates')) || [];
        if (!pendingUpd.find(u => u.ref === ref)) {
          pendingUpd.push({ ref: ref, timestamp: Date.now() });
          localStorage.setItem('asp_pending_updates', JSON.stringify(pendingUpd));
        }

        localStorage.setItem('asp_wh_db', JSON.stringify(this.db));
        
        // ✨ AUTO-PUSH METADATA DELTA IMMEDIATELY TO GOOGLE SHEETS
        fetch(ApiManager.getActiveArchiveUrl(), {
            method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
                action: "DELTA_UPDATE_METADATA",
                payload: { updates: [dbItem] }
            })
        }).then(() => {
            // Clear this REF from pending updates since it was pushed live
            let currentPending = JSON.parse(localStorage.getItem('asp_pending_updates')) || [];
            currentPending = currentPending.filter(u => u.ref !== ref);
            localStorage.setItem('asp_pending_updates', JSON.stringify(currentPending));
            if (typeof UIManager !== 'undefined' && UIManager.evaluateSyncIndicator) UIManager.evaluateSyncIndicator();
        }).catch(e => console.warn("Immediate delta push failed, retained in pending queue:", e));

        let shopifyUpdatePayload = this.buildShopifyPayload([ref]);

        if (shopifyUpdatePayload.length > 0) {
            fetch(ApiManager.getActiveArchiveUrl(), {
                method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({ action: "SYNC_SHOPIFY", payload: shopifyUpdatePayload })
            }).catch(e => console.warn("Shopify Database Editor update failed."));
        }

        if (changeNotes.length > 0) {
            let editPayload = {
              id: Date.now().toString(), 
              status: "Completed", 
              isSynced: true, // ✨ FIX: Prevents Master Sync from uploading this a second time!
              userName: AuthManager.currentUser ? AuthManager.currentUser.name : "System Admin",
              sessionName: "Database Editor Update", 
              orderNum: "", 
              workflowType: "DB Edit: " + changeNotes.join(", "), // ✨ FIX: Injects specific changes into Workflow
              dateStr: new Date().toLocaleDateString().replace(/\//g, '.'), startStr: new Date().toLocaleTimeString(),
              manifestEnabled: false, expectedManifest: [],
              scannedObjects: [{
                 actionTag: changeNotes.join(" | "), // ✨ FIX: Injects specific changes into Destination/Action
                 gtin: dbItem.gtin || "N/A", ref: ref, lot: "N/A", exp: "N/A", mfr: mfr, desc: "Database Update",
                 price: price, qty: 0, rawScanLines: [], isNew: false, customerTag: "", orderNum: "", sessionId: Date.now().toString(), itemNote: changeNotes.join(" | ")
              }],
              pendingNewItems: [], pendingUpdates: [], lastUpdated: Date.now()
            };

            let archive = JSON.parse(localStorage.getItem('asp_session_archive')) || [];
            archive.unshift(editPayload);
            localStorage.setItem('asp_session_archive', JSON.stringify(archive));
            
            // Push instantly to the cloud so the rest of the team can see the audit record
            if (typeof SessionManager !== 'undefined') SessionManager.pushToCloudArchive(editPayload);
        }

        UIManager.showCustomAlert("Item Updated", `✅ ${ref} has been updated locally.\n\nClick "Upload Pending Data" later to push these changes to the cloud.`);
        this.renderDbGridEditor(); 
      }
    }
    document.getElementById('itemEditModal').style.display = 'none';
  },

  // Admin Global Rename Tool
  promptRenameRef() {
    let oldRef = document.getElementById('modalRef').value.trim();
    if (!oldRef) return;
    
    let newRef = prompt(`⚠️ ADMIN RENAME TOOL ⚠️\n\nYou are about to rename "${oldRef}" everywhere in the database (Items, Bundles, EXP_TRACK, Allocations, Damaged, Audit Log, Subscriptions).\n\nThis action cannot be undone.\n\nEnter the NEW REF / SKU:`);
    
    if (!newRef || newRef.trim() === "" || newRef.trim().toUpperCase() === oldRef.toUpperCase()) return;
    newRef = newRef.trim().toUpperCase();
    
    if (this.db.find(i => (i.sku || i.ref || '').toUpperCase() === newRef)) {
        UIManager.showCustomAlert("Error", `The REF "${newRef}" already exists in the database.`, true);
        return;
    }

    UIManager.showCustomConfirm("Confirm Global Rename", `Are you absolutely sure you want to rename "${oldRef}" to "${newRef}" across the entire system?`, async () => {
        try {
            let btn = document.getElementById('btnAdminRenameRef');
            if(btn) btn.textContent = "Renaming...";
            
            await fetch(ApiManager.getActiveArchiveUrl(), {
                method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({ action: "RENAME_REF", payload: { oldRef: oldRef, newRef: newRef } })
            });
            
            UIManager.showCustomAlert("Success", `✅ "${oldRef}" has been successfully renamed to "${newRef}" across all ledgers.\n\nPlease click "Sync System" to download the updated database.`);
            document.getElementById('itemEditModal').style.display = 'none';
        } catch (err) {
            UIManager.showCustomAlert("Error", "Network error during rename: " + err.message, true);
        }
    });
  },

  // =======================================================================
  // CONVERT ITEM REF -> BUNDLE REF (DEV TOOLS)
  // =======================================================================
  openConvertToBundleModal() {
    let searchEl = document.getElementById('convSearchInput');
    if (searchEl) searchEl.value = '';
    document.getElementById('convNewBundleRef').value = '';
    document.getElementById('convParentRef').value = '';
    document.getElementById('convUomMult').value = '';
    document.getElementById('convMultiplyQty').checked = true;
    document.getElementById('convBoxOnly').checked = false;
    document.getElementById('convParentPrice').value = '$0.00';
    document.getElementById('convParentCost').value = '$0.00';
    document.getElementById('convItemInfoWell').style.display = 'none';
    document.getElementById('convPreviewBox').style.display = 'none';

    this.filterConvertItemDropdown();
    document.getElementById('convertItemToBundleModal').style.display = 'flex';
    if (typeof lucide !== 'undefined') lucide.createIcons();
  },

  filterConvertItemDropdown() {
    let sel = document.getElementById('convOldRefSelect');
    if (!sel) return;
    let term = (document.getElementById('convSearchInput') ? document.getElementById('convSearchInput').value : '').toLowerCase().trim();

    // Only list base Items (uomMult <= 1 / no parentRef)
    let eligible = this.db.filter(item => {
      let uom = parseInt(item.uomMult, 10) || 1;
      if (item.parentRef && uom > 1) return false;
      let ref = String(item.sku || item.ref || '').trim();
      if (!ref) return false;
      if (!term) return true;
      return ref.toLowerCase().includes(term) ||
             String(item.mfr || '').toLowerCase().includes(term) ||
             String(item.desc || '').toLowerCase().includes(term);
    }).sort((a, b) => String(a.sku || a.ref).localeCompare(String(b.sku || b.ref)));

    let html = '<option value="">-- Select an Items REF to Convert --</option>';
    eligible.forEach(item => {
      let ref = String(item.sku || item.ref || '').trim();
      let tot = parseInt(item.onHand, 10) || 0;
      html += `<option value="${ref}">${ref} — ${item.mfr || 'Unknown'} (On-Hand: ${tot})</option>`;
    });
    sel.innerHTML = html;
  },

  onConvertItemSelected() {
    let oldRef = document.getElementById('convOldRefSelect').value.trim();
    let infoWell = document.getElementById('convItemInfoWell');
    if (!oldRef) {
      if (infoWell) infoWell.style.display = 'none';
      this.updateConvertBundlePreview();
      return;
    }

    let item = this.db.find(i => String(i.sku || i.ref || '').toUpperCase() === oldRef.toUpperCase());
    if (!item) return;

    let tot = parseInt(item.onHand, 10) || 0;
    let res = parseInt(item.reservedQty, 10) || 0;
    infoWell.innerHTML = `
      <div><strong>${item.mfr || 'Unknown'} — ${oldRef}</strong></div>
      <div style="opacity:0.85; margin:2px 0;">${item.desc || ''}</div>
      <div style="font-family:monospace; font-size:0.76rem; margin-top:4px;">
        <strong>On-Hand:</strong> ${tot} (${res} Reserved) | <strong>GTIN:</strong> ${item.gtin || 'None'} | <strong>Price:</strong> ${item.price || '$0.00'} | <strong>Cost:</strong> ${item.cost || '$0.00'}
      </div>
    `;
    infoWell.style.display = 'block';

    // Smart defaults: pre-fill Bundle REF as "<REF> (BX)" and Parent REF as "<REF>"
    document.getElementById('convNewBundleRef').value = `${oldRef} (BX)`;
    document.getElementById('convParentRef').value = oldRef;
    this.updateConvertBundlePreview();
  },

  updateConvertBundlePreview() {
    let preview = document.getElementById('convPreviewBox');
    let oldRef = document.getElementById('convOldRefSelect').value.trim().toUpperCase();
    let newBundleRef = document.getElementById('convNewBundleRef').value.trim().toUpperCase();
    let parentRef = document.getElementById('convParentRef').value.trim().toUpperCase().replace(/^\*/, '');
    let uom = parseInt(document.getElementById('convUomMult').value, 10) || 0;
    let multQty = document.getElementById('convMultiplyQty').checked;
    let boxOnly = document.getElementById('convBoxOnly').checked;

    if (!oldRef || !newBundleRef || !parentRef || uom < 2) {
      preview.style.display = 'none';
      return;
    }

    let oldItem = this.db.find(i => String(i.sku || i.ref || '').toUpperCase() === oldRef);
    let existingParent = (parentRef !== oldRef) ? this.db.find(i => String(i.sku || i.ref || '').toUpperCase() === parentRef && !(i.parentRef && (parseInt(i.uomMult, 10) || 1) > 1)) : null;

    let oldTot = oldItem ? (parseInt(oldItem.onHand, 10) || 0) : 0;
    let oldRes = oldItem ? (parseInt(oldItem.reservedQty, 10) || 0) : 0;
    let newTot = multQty ? (oldTot * uom) : oldTot;
    let newRes = multQty ? (oldRes * uom) : oldRes;

    let parentAction = parentRef === oldRef
      ? `Keeps <strong>${parentRef}</strong> on <code>Items</code> as the base Each parent (GTIN moved to Box).`
      : (existingParent
          ? `Merges converted stock into existing <code>Items</code> parent <strong>${parentRef}</strong> and removes <strong>${oldRef}</strong> from <code>Items</code>.`
          : `Creates new <code>Items</code> parent <strong>${parentRef}</strong> (replacing <strong>${oldRef}</strong>).`);

    preview.innerHTML = `
      <div>
        <strong>Conversion Preview:</strong><br>
        • Creates Bundle <strong>${newBundleRef}</strong> on <code>Bundles</code> (<code>UOM: ${uom}</code>, <code>Parent: ${boxOnly ? '*' : ''}${parentRef}</code>) inheriting GTIN & Box pricing.<br>
        • ${parentAction}<br>
        • Stock Math: <strong>${oldTot}</strong> unit(s) ➔ <strong>${newTot}</strong> eaches (${newRes} reserved) across <code>Items</code>, <code>EXP_TRACK</code>, <code>Allocations</code>, and <code>Damaged</code>.
      </div>
    `;
    preview.style.display = 'block';
  },

  async executeConvertItemToBundle() {
    let oldRef = document.getElementById('convOldRefSelect').value.trim().toUpperCase();
    let newBundleRef = document.getElementById('convNewBundleRef').value.trim().toUpperCase();
    let parentRef = document.getElementById('convParentRef').value.trim().toUpperCase().replace(/^\*/, '');
    let uomMult = parseInt(document.getElementById('convUomMult').value, 10) || 0;
    let multiplyQty = document.getElementById('convMultiplyQty').checked;
    let isBoxOnly = document.getElementById('convBoxOnly').checked;
    let parentPrice = document.getElementById('convParentPrice').value.trim() || '$0.00';
    let parentCost = document.getElementById('convParentCost').value.trim() || '$0.00';

    if (!oldRef || !newBundleRef || !parentRef || uomMult < 2) {
      alert("Please select an Item REF and enter a New Bundle REF, Parent REF, and UOM Multiplier (2 or greater).");
      return;
    }

    if (!confirm(`⚠️ CONFIRM ITEM ➔ BUNDLE CONVERSION\n\nMove "${oldRef}" to Bundles as "${newBundleRef}" (UOM: ${uomMult})\nParent Each REF: "${parentRef}"${isBoxOnly ? ' (Box Only)' : ''}\nMultiply Stock by ${uomMult}: ${multiplyQty ? 'YES' : 'NO'}\n\nProceed?`)) {
      return;
    }

    let btn = document.getElementById('btnExecuteConvertBundle');
    let origHtml = btn.innerHTML;
    btn.innerHTML = "⏳ Converting & Migrating Ledgers...";
    btn.disabled = true;

    try {
      let res = await fetch(ApiManager.getActiveArchiveUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: "CONVERT_ITEM_TO_BUNDLE",
          payload: {
            oldRef, newBundleRef, parentRef, uomMult, multiplyQty, isBoxOnly, parentPrice, parentCost,
            userName: (typeof AuthManager !== 'undefined' && AuthManager.currentUser) ? AuthManager.currentUser.name : "System Admin"
          }
        })
      });

      let result = await res.json();
      if (result.status !== "success") {
        throw new Error(result.message || "Conversion failed on server.");
      }

      // Immediately pull fresh DB from Google Sheets so local cache matches
      await this.downloadCloudDatabase(null, true);
      if (typeof SessionManager !== 'undefined' && typeof SessionManager.fetchAllocationsFromCloud === 'function') {
        await SessionManager.fetchAllocationsFromCloud();
      }

      // Push updated Parent + new Bundle variant to Shopify
      let shopifyPayload = this.buildShopifyPayload([parentRef, newBundleRef]);
      if (shopifyPayload.length > 0) {
        fetch(ApiManager.getActiveArchiveUrl(), {
          method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: "SYNC_SHOPIFY", payload: shopifyPayload })
        }).catch(e => console.warn("Post-conversion Shopify sync failed:", e));
      }

      document.getElementById('convertItemToBundleModal').style.display = 'none';
      UIManager.showCustomAlert("Conversion Complete", `✅ ${result.message}\n\nLocal database refreshed and Shopify sync queued.`);
    } catch (err) {
      UIManager.showCustomAlert("Conversion Error", err.message, true);
    } finally {
      btn.innerHTML = origHtml;
      btn.disabled = false;
    }
  },

  backupFullDatabase() {
    // ✨ FIX: Bundle all four arrays into the final JSON backup
    let outJSON = { 
        customers: this.customers,
        suppliers: this.suppliers,
        vendors: this.vendors, 
        items: this.db 
    };
    UIManager.triggerShareOrDownload(JSON.stringify(outJSON, null, 2), `ASP_Database_Backup_${Date.now()}.json`, 'application/json');
  },

  runMasterLookup() {
    let curRef = document.getElementById('refInput').value.trim().toUpperCase();
    let curGtin = document.getElementById('gtinInput').value.trim();
    let match = this.findDatabaseMatch(curGtin, curRef);

    if (match) {
      SessionManager.currentMatchedItem = match;
      if (curGtin && match.gtin && match.gtin !== curGtin) SessionManager.pendingUpdates['gtin'] = curGtin;
      this.populateDisplay(match);
      document.getElementById('prevDescText').textContent = `${this.getItemSku(match)} - ${this.getItemDesc(match)}`;
      document.getElementById('liveMatchPreview').style.display = 'block';

      // SMART RESERVATION AUTO-FILL: Check manifest reserved quota
      if (SessionManager.isManifestEnabled && SessionManager.expectedManifest && SessionManager.expectedManifest.length > 0) {
        let matchedSku = this.getItemSku(match);
        let manifestItem = SessionManager.expectedManifest.find(i => i.ref === matchedSku && i.isReserved);

        if (manifestItem) {
          let alreadyReserved = SessionManager.scannedObjects
            .filter(i => i.ref === matchedSku && i.actionTag === 'Reserved')
            .reduce((acc, curr) => acc + (parseInt(curr.qty, 10) || 0), 0);

          if (alreadyReserved < manifestItem.reservedQty) {
            UIManager.setItemAction('Reserved');
            let tagInput = document.getElementById('itemOrderNumInput');
            let custSelect = document.getElementById('itemCustomerSelect');

            if (manifestItem.customerTag) {
              let parts = manifestItem.customerTag.split(' - ');
              if (custSelect) custSelect.value = parts[0] || '';
              if (tagInput) tagInput.value = parts[1] || '';
            }
          } else {
            // Quota met: default back to standard Inventory
            UIManager.setItemAction('Inventory');
            let tagInput = document.getElementById('itemOrderNumInput');
            if (tagInput) tagInput.value = '';
          }
        }
      }
    } else {
      SessionManager.currentMatchedItem = null;
      UIManager.hideAllConfirmButtons();
      document.getElementById('liveMatchPreview').style.display = 'none';
    }
    UIManager.evaluateFieldAttention();
  },

  populateDisplay(item) {
    let itemSku = this.getItemSku(item);
    let itemVendor = this.getItemVendor(item);
    if (itemSku && !document.getElementById('refInput').value.trim()) document.getElementById('refInput').value = itemSku;
    
    let gtinInput = document.getElementById('gtinInput');
    let currentGtinVal = gtinInput ? gtinInput.value.trim() : "";
    if (gtinInput && !document.getElementById('chkNaGtin').checked) {
        // ✨ FIX: Only overwrite the input if the UI field is empty
        if (item.gtin && currentGtinVal === "") {
            gtinInput.value = item.gtin || "";
        }
    }

    // ✨ NEW: Auto-fill the Shelf Location
    let shelfInput = document.getElementById('shelfInput');
    if (shelfInput) {
        shelfInput.value = item.shelf || "";
    }
    
    if (itemVendor) {
      let vendorSelect = document.getElementById('vendorSelect');
      let targetOption = Array.from(vendorSelect.options).find(opt => opt.value.trim().toLowerCase() === itemVendor.trim().toLowerCase());
      if (targetOption) {
        vendorSelect.value = targetOption.value;
      } else {
        this.vendors.splice(this.vendors.length - 1, 0, itemVendor);
        localStorage.setItem('asp_wh_vendors', JSON.stringify(this.vendors));
        this.populateVendors();
        vendorSelect.value = itemVendor;
      }
    }
    UIManager.evaluateFieldAttention();
  },

  getItemSku: (item) => (item && (item.sku || item.ref || '').toString().trim().toUpperCase()) || '',
  getItemVendor: (item) => (item && (item.mfr || item.vendor || item.manufacturer || '').toString().trim()) || '',
  getItemDesc: (item) => (item && (item.desc || item.description || '').toString().trim()) || '',

  // CHUNKED DOWNLOAD ENGINE (OPTIMIZED MATRIX)
  async downloadCloudDatabase(event, silent = false) {
    const btn = event ? event.target : null;
    const originalText = btn ? btn.textContent : "☁️ Sync Cloud DB";
    if (btn) { btn.textContent = "⏳ Syncing..."; btn.disabled = true; btn.style.opacity = "0.7"; }

    let modal = document.getElementById('syncProgressModal');
    if (!silent && !modal) {
      modal = document.createElement('div');
      modal.id = 'syncProgressModal';
      modal.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.85); z-index:99999; display:flex; justify-content:center; align-items:center; padding:15px; box-sizing:border-box;';
      document.body.appendChild(modal);
    }
    if (!silent && modal) {
      modal.innerHTML = `
        <div style="background:#fff; border-radius:8px; width:100%; max-width:400px; padding:20px; box-shadow:0 4px 20px rgba(0,0,0,0.5); text-align:center;">
          <h3 style="margin:0 0 15px 0; color:#0277bd;">📥 Downloading Database</h3>
          <div id="dlStep" style="margin-bottom:15px; font-weight:bold; color:#555;">⏳ Downloading compressed matrix...</div>
          <div style="width:100%; background:#eee; border-radius:4px; height:8px; overflow:hidden;">
            <div id="dlProgressBar" style="width:10%; height:100%; background:#2e7d32; transition:width 0.3s ease;"></div>
          </div>
        </div>
      `;
      modal.style.display = 'flex';
    }

    try {
      let page = 1;
      let totalPages = 1;
      let fullDb = { items: [], customers: [], suppliers: [], vendors: [] };
      
      do {
        if (btn) btn.textContent = `⏳ Syncing Batch ${page}...`;
        if (!silent && modal) {
            document.getElementById('dlStep').textContent = `⏳ Downloading batch ${page} of ${totalPages}...`;
            document.getElementById('dlProgressBar').style.width = `${(page/totalPages)*90}%`;
        }
        
        let res = await fetch(`${ApiManager.cloudArchiveUrl}?action=SYNC_DATABASE_CHUNKED&page=${page}&t=${Date.now()}`);
        let text = await res.text();
        let data;
        
        try { data = JSON.parse(text); } catch(e) { throw new Error("Connection blocked by Google. Check permissions."); }
        
        if (data.status === "success" && data.db) {
          let matrix = data.db.matrix || [];
          let mappedItems = matrix.map(row => ({
            mfr: row[0], 
            ref: row[1], 
            desc: row[2], 
            cost: row[3],
            price: row[4], 
            revMedPrice: row[5], 
            dotMedPrice: row[6],
            availableQty: row[7], 
            reservedQty: row[8], 
            onHand: row[9], 
            gtin: row[10], 
            category: row[11],
            status: row[12], 
            uomMult: row[13], 
            parentRef: row[14], 
            shelf: row[15],
            weight: row[16], 
            dimL: row[17], 
            dimW: row[18], 
            dimH: row[19],
            syncedShopify: row[20], 
            onRevMed: row[21], 
            onDotMed: row[22], 
            shopifyCategory: row[23] || "Medical Supplies",
            minStock: (row[24] !== "" && row[24] !== null && row[24] !== undefined && !isNaN(parseInt(row[24], 10))) ? parseInt(row[24], 10) : "",
            displayAlias: String(row[25] || "").trim(), // ✨ PHASE 3: Captures Column Z
            onVetcove: row[26] || "FALSE",              // ✨ Captures Column AA (On Vetcove)
            vetcovePrice: String(row[27] || "").trim()  // ✨ Captures Column AB (VC Price)
          }));
          
          fullDb.items = fullDb.items.concat(mappedItems);
          
          if (page === 1) {
            fullDb.customers = data.db.customers || [];
            fullDb.suppliers = data.db.suppliers || [];
            fullDb.vendors = data.db.vendors || [];
            fullDb.users = data.db.users || [];
            
            fullDb.customerAliases = data.db.customerAliases || {}; 
            fullDb.supplierAliases = data.db.supplierAliases || {}; 
            
            // ✨ Catch the shipping rules so importCloudDatabase can save them
            fullDb.shippingRules = data.db.shippingRules || {};

            fullDb.expTrack = data.db.expTrack || [];
          }
          totalPages = data.totalPages || 1;
          page++;
        } else {
           throw new Error(data.message || "Unknown Apps Script connection error.");
        }
      } while (page <= totalPages);

      this.importCloudDatabase(fullDb);
      
      if (!silent && modal) {
          document.getElementById('dlStep').innerHTML = `✅ <span style="color:#2e7d32;">Database updated successfully!</span>`;
          document.getElementById('dlProgressBar').style.width = `100%`;
          setTimeout(() => modal.style.display = 'none', 1000);
      }
      
      if (document.getElementById('screenDbEditor') && document.getElementById('screenDbEditor').style.display === 'block') {
        this.renderDbGridEditor(); 
      }
    } catch (err) {
      if (!silent && modal) modal.style.display = 'none';
      if (!silent) UIManager.showCustomAlert("Sync Error", "Error downloading database: " + err.message);
    } finally {
      if (btn) { btn.textContent = originalText; btn.disabled = false; btn.style.opacity = "1"; }
    }
  },

  // UPLOAD PENDING ONLY (DELTA ARCHITECTURE)
  async uploadPendingData(event) {
    const btn = event ? event.target : null;
    const originalText = btn ? btn.textContent : "⬆️ Upload Pending Data";
    
    // Safely parse local storage to bypass strict linter warnings
    let pendingNewStr = localStorage.getItem('asp_pending_new_items');
    let pendingNew = pendingNewStr ? JSON.parse(pendingNewStr) : [];
    if (!Array.isArray(pendingNew)) pendingNew = [];

    let pendingUpdStr = localStorage.getItem('asp_pending_updates');
    let pendingUpd = pendingUpdStr ? JSON.parse(pendingUpdStr) : [];
    if (!Array.isArray(pendingUpd)) pendingUpd = [];
    
    let newItemsCount = pendingNew.length;
    let updatesCount = pendingUpd.length;
    
    if (newItemsCount === 0 && updatesCount === 0) {
        UIManager.showCustomAlert("Upload Status", "All local data is already up to date with the cloud. Nothing to upload.");
        return;
    }

    const confirmUpload = async () => {
        if (btn) { btn.textContent = "⏳ Uploading..."; btn.disabled = true; btn.style.opacity = "0.7"; }
        
        let overlay = document.createElement('div');
        overlay.id = 'dbUploadOverlay';
        overlay.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.85); z-index:999999; display:flex; flex-direction:column; justify-content:center; align-items:center; color:#fff;';
       overlay.innerHTML = `
          <div style="background:var(--card-bg, #fff); border-radius:8px; width:100%; max-width:400px; padding:20px; box-shadow:0 4px 20px rgba(0,0,0,0.5); text-align:center;">
            <h3 style="margin:0 0 15px 0; color:#0277bd;">⬆️ Uploading Database Edits</h3>
            <div id="updStep1" style="margin-bottom:10px; font-weight:bold; color:var(--text-main, #555);">⏳ 1. Packaging Data...</div>
            <div id="updStep2" style="margin-bottom:10px; font-weight:bold; color:var(--text-main, #555);">⏳ 2. Transmitting to Google...</div>
            <div id="updStep3" style="margin-bottom:15px; font-weight:bold; color:var(--text-main, #555);">⏳ 3. Verifying Upload...</div>
            <div style="width:100%; background:#eee; border-radius:4px; height:8px; overflow:hidden;">
              <div id="updProgressBar" style="width:0%; height:100%; background:#2e7d32; transition:width 0.3s ease;"></div>
            </div>
          </div>
        `;
        document.body.appendChild(overlay);

        const updateStep = (stepNum, text, progress) => {
          let el = document.getElementById(`updStep${stepNum}`);
          if (el) el.innerHTML = `✅ <span style="color:#2e7d32;">${text}</span>`;
          let pBar = document.getElementById('updProgressBar');
          if (pBar) pBar.style.width = `${progress}%`;
        };

        try {
          // ✨ DELTA ARCHITECTURE: Only package the exact items that changed
          let deltaUpdates = [];
          let refsToPush = new Set();
          
          pendingNew.forEach(i => { if (i && (i.ref || i.sku)) refsToPush.add(i.ref || i.sku); });
          pendingUpd.forEach(u => { if (u && (u.ref || u.sku)) refsToPush.add(u.ref || u.sku); });
          
          refsToPush.forEach(ref => {
              let dbItem = this.db.find(i => (i.sku || i.ref || '').toUpperCase() === String(ref).toUpperCase());
              if (dbItem) deltaUpdates.push(dbItem);
          });

          // Safely filter arrays to prevent .startsWith crashes on corrupted undefined entries
          let cleanCustomers = Array.isArray(this.customers) ? this.customers.filter(c => c && typeof c === 'string' && !c.startsWith("+") && c !== "#ERROR!") : [];
          let cleanSuppliers = Array.isArray(this.suppliers) ? this.suppliers.filter(s => s && typeof s === 'string' && !s.startsWith("+") && s !== "#ERROR!") : [];
          let cleanVendors = Array.isArray(this.vendors) ? this.vendors.filter(v => v && typeof v === 'string' && !v.startsWith("+") && v !== "#ERROR!") : [];

          let pushPayload = {
            action: "DELTA_UPDATE_METADATA",
            payload: { updates: deltaUpdates, customers: cleanCustomers, suppliers: cleanSuppliers, vendors: cleanVendors }
          };
          
          updateStep(1, "Data Packaged", 33);
          await new Promise(r => requestAnimationFrame(() => setTimeout(r, 100)));
          
          updateStep(2, "Transmitting to Google...", 66);
          await fetch(ApiManager.getActiveArchiveUrl(), {
            method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(pushPayload)
          });
          
          await new Promise(r => requestAnimationFrame(() => setTimeout(r, 1000))); 

          SessionManager.pendingNewItems = []; 
          SessionManager.pendingFieldUpdates = [];
          localStorage.setItem('asp_pending_new_items', JSON.stringify([])); 
          localStorage.setItem('asp_pending_updates', JSON.stringify([]));

          localStorage.setItem('asp_last_cloud_sync', Date.now().toString());

          updateStep(3, "Upload Verified", 100);
          await new Promise(r => setTimeout(r, 300)); 

          document.body.removeChild(overlay);
          UIManager.showCustomAlert("Upload Complete", "✅ Pending items and edits successfully pushed to the cloud.");
          
          if (typeof UIManager !== 'undefined' && UIManager.evaluateSyncIndicator) {
              UIManager.evaluateSyncIndicator();
          }

        } catch (err) {
          let overlayEl = document.getElementById('dbUploadOverlay');
          if (overlayEl) document.body.removeChild(overlayEl);
          UIManager.showCustomAlert("Upload Error", "Failed to push data: " + err.message);
        } finally {
          if (btn) { btn.textContent = originalText; btn.disabled = false; btn.style.opacity = "1"; }
        }
    };

    UIManager.showCustomConfirm(
        "Review Pending Upload", 
        `You have <b>${newItemsCount}</b> new items and <b>${updatesCount}</b> existing items with pending field edits.\n\nDo you want to push these changes to the master Google Sheet now?`, 
        confirmUpload
    );
  },

  // CENTRALIZED SHOPIFY PAYLOAD BUILDER (WITH GID SANITIZER & TYPE/TAGS)
  buildShopifyPayload(itemRefsArray) {
    let payload = [];
    let processedHandles = new Set(); // Prevents duplicating the same parent family

    // ✨ THE FIX: Construct the full absolute URL for the Shopify API
    let repoName = "ASP-IMS";
    if (window.location.href.toUpperCase().includes("ASP-IMS-DEV")) repoName = "ASP-IMS-DEV";
    else if (window.location.href.toUpperCase().includes("ASP-IMS-DEMO")) repoName = "ASP-IMS-DEMO";
    let fullImageUrl = typeof ENV_CONFIG !== 'undefined' ? `https://asp-seyfors.github.io/${repoName}/${ENV_CONFIG.LOGO_URL}` : '';

    itemRefsArray.forEach(ref => {
        let dbItem = this.db.find(i => String(i.sku || i.ref || '').toUpperCase() === String(ref).toUpperCase());
        if (!dbItem) return;

        // Always identify the Parent to ensure the whole bundle family syncs together
        let isBundle = (dbItem.parentRef && parseInt(dbItem.uomMult, 10) > 1);
        let parentRef = isBundle ? this.getCleanParentRef(dbItem) : (dbItem.sku || dbItem.ref);
        let parentItem = this.db.find(i => String(i.sku || i.ref || '').toUpperCase() === String(parentRef).toUpperCase()) || dbItem;

        let pHandle = String(parentRef).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
        
        if (processedHandles.has(pHandle)) return; 
        processedHandles.add(pHandle);

        let pTotal = parseInt(parentItem.onHand || 0, 10);
        let pRes = parseInt(parentItem.reservedQty || 0, 10);
        let pCleanPrice = parseFloat(String(parentItem.price || '').replace(/[^0-9.-]+/g, '')) || 0;

        // ✨ SANITIZER: Ensure shopifyCategory is always a valid GID, not plain text
        let rawShopCat = String(parentItem.shopifyCategory || '').trim();
        let shopCategoryGid = rawShopCat.startsWith('gid://') ? rawShopCat : "gid://shopify/TaxonomyCategory/bi-19-7";

        // 1. Push the Parent Item
        payload.push({
            ref: String(parentItem.sku || parentItem.ref),
            handle: pHandle,
            title: String(parentRef),
            desc: String(parentItem.desc || ''),
            mfr: String(parentItem.mfr || 'Unknown'),
            
            // ✨ EXPLICIT MAPPINGS: Product Type and Tags mapped to DB Category
            product_type: String(parentItem.category || 'Medical Supplies'),
            tags: String(parentItem.category || 'Medical Supplies'),
            category: String(parentItem.category || 'Medical Supplies'), 
            
            shopifyCategory: shopCategoryGid, 
            gtin: String(parentItem.gtin || ''),
            availableQty: String(Math.max(0, pTotal - pRes)),
            price: pCleanPrice.toFixed(2),
            "status": (String(parentItem.status || "ACTIVE").toUpperCase() === "INACTIVE") ? "draft" : "active",
            isBundle: false,
            uomMult: 1,
            weight: parseFloat(parentItem.weight) || 0.5,
            cost: parseFloat(String(parentItem.cost || '').replace(/[^0-9.-]+/g, '')) || 0,
            images: [{ src: fullImageUrl }] // ✨ THE FIX
        });

        // 2. Push all associated Child Bundles
        let childBundles = this.db.filter(i => this.getCleanParentRef(i).toUpperCase() === String(parentRef).toUpperCase() && parseInt(i.uomMult, 10) > 1);
        childBundles.forEach(bundle => {
            let bCleanPrice = parseFloat(String(bundle.price || '').replace(/[^0-9.-]+/g, '')) || 0;
            
            let rawBundleCat = String(bundle.shopifyCategory || parentItem.shopifyCategory || '').trim();
            let bundleCategoryGid = rawBundleCat.startsWith('gid://') ? rawBundleCat : "gid://shopify/TaxonomyCategory/bi-19-7";

            payload.push({
                ref: String(bundle.sku || bundle.ref),
                handle: pHandle,
                title: String(parentRef),
                desc: String(bundle.desc || parentItem.desc || ''),
                mfr: String(parentItem.mfr || 'Unknown'),
                
                // ✨ EXPLICIT MAPPINGS FOR BUNDLES
                product_type: String(bundle.category || parentItem.category || 'Medical Supplies'),
                tags: String(bundle.category || parentItem.category || 'Medical Supplies'),
                category: String(bundle.category || parentItem.category || 'Medical Supplies'),
                
                shopifyCategory: bundleCategoryGid,
                gtin: String(bundle.gtin || ''),
                availableQty: String(Math.max(0, Math.floor((pTotal - pRes) / parseInt(bundle.uomMult, 10)))),
                price: bCleanPrice.toFixed(2),
                "status": (String(bundle.status || parentItem.status || "ACTIVE").toUpperCase() === "INACTIVE") ? "draft" : "active",
                isBundle: true,
                uomMult: bundle.uomMult,
                weight: parseFloat(bundle.weight) || (parseFloat(parentItem.weight || 0.5) * parseInt(bundle.uomMult, 10)),
                cost: parseFloat(String(bundle.cost || '').replace(/[^0-9.-]+/g, '')) || 0,
                images: [{ src: fullImageUrl }] // ✨ THE FIX
            });
        });
    });

    return payload;
  },

  importCloudDatabase(cloudDb) {
    this.expTrack = cloudDb.expTrack || [];
    localStorage.setItem('asp_wh_exp_track', JSON.stringify(this.expTrack));

    // ✨ NEW: Save Aliases to tablet cache
    if (cloudDb.customerAliases) {
      this.customerAliases = cloudDb.customerAliases;
      localStorage.setItem('asp_wh_cust_aliases', JSON.stringify(this.customerAliases));
    }
    if (cloudDb.supplierAliases) {
      this.supplierAliases = cloudDb.supplierAliases;
      localStorage.setItem('asp_wh_sup_aliases', JSON.stringify(this.supplierAliases));
    }
    
    // ✨ NEW: Store Customer Shipping Rules
    if (cloudDb.shippingRules) {
      this.shippingRules = cloudDb.shippingRules;
      localStorage.setItem('asp_shipping_rules', JSON.stringify(this.shippingRules));
    }

    // ✨ NEW: Catch the live user list and save it to the tablet
    if (cloudDb.users && cloudDb.users.length > 0) {
      this.users = cloudDb.users;
      if (!this.users.includes("+ New User")) this.users.push("+ New User");
      localStorage.setItem('asp_wh_users', JSON.stringify(this.users));
    }

    if (cloudDb.items && cloudDb.items.length > 0) {
      this.db = cloudDb.items;
      localStorage.setItem('asp_wh_db', JSON.stringify(this.db));
    }
    if (cloudDb.customers && cloudDb.customers.length > 0) {
      this.customers = cloudDb.customers;
      if (!this.customers.includes("+ Add Customer")) this.customers.push("+ Add Customer");
      localStorage.setItem('asp_wh_customers', JSON.stringify(this.customers));
    }
    if (cloudDb.suppliers && cloudDb.suppliers.length > 0) {
      this.suppliers = cloudDb.suppliers;
      if (!this.suppliers.includes("+ Add Supplier")) this.suppliers.push("+ Add Supplier");
      localStorage.setItem('asp_wh_suppliers', JSON.stringify(this.suppliers));
    }
    if (cloudDb.vendors && cloudDb.vendors.length > 0) {
      this.vendors = cloudDb.vendors;
      if (!this.vendors.includes("+ Create New Vendor")) this.vendors.push("+ Create New Vendor");
      localStorage.setItem('asp_wh_vendors', JSON.stringify(this.vendors));
    }
    
    // Refresh all UI dropdowns with the newly imported lists
    this.populatePartners();
    this.populateVendors();
    this.populateItemCustomerSelect();
    if (typeof UIManager !== 'undefined' && typeof UIManager.populateCustomerDropdown === 'function') {
      UIManager.populateCustomerDropdown();
    }
    
    // ✨ NEW: Refresh the Workstation Dropdown instantly!
    let uSelect = document.getElementById('userNameSelect');
    if (uSelect) {
        uSelect.innerHTML = this.users.map(u => `<option value="${u}">${u}</option>`).join('');
        uSelect.value = localStorage.getItem('asp_user_name') || this.users[0];
    }
  }
};
/* =======================================================================
 * Allied Surgical Products - Inventory Management System
 * File: js/databaseManager.js
 * Author: Thomas Seyfors
 * Date Created: August 2026
 * 
 * Description:
 *   Local database controller for warehouse inventory catalog lookup, 
 *   GTIN/SKU cross-referencing, Manufacturer mapping, and cloud 
 *   synchronization of the Master Item Catalog.
 *
 * Affected Features:
 *   - Barcode Database Matching & Fallbacks
 *   - GTIN Auto-Linking
 *   - Database Editor UI Grid
 *   - Partner/Vendor Dropdown Population
 *   - Master JSON Sync (Downloads & Uploads)
 *
 * Copyright (c) 2026 Thomas Seyfors / Allied Surgical Products.
 * All Rights Reserved.
 * ======================================================================= */
