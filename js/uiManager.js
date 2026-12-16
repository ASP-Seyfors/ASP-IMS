const UIManager = {// GLOBAL CONFIGURATIONS
  printTimeout: 1600,
  

  handleSandboxToggle(chkEl) {
    let isChecked = chkEl.checked;
    
    // Check if there is pending data that hasn't been pushed
    let archive = JSON.parse(localStorage.getItem('asp_session_archive')) || [];
    let pendingSessions = archive.filter(s => s.status === 'Pending' || (s.status === 'Completed' && !s.isSynced));
    let pendingNew = JSON.parse(localStorage.getItem('asp_pending_new_items')) || [];
    let pendingUpd = JSON.parse(localStorage.getItem('asp_pending_updates')) || [];

    if (pendingSessions.length > 0 || pendingNew.length > 0 || pendingUpd.length > 0) {
      this.showCustomAlert("Action Blocked", "You have pending sessions or un-synced database edits! Please upload or purge your local history before switching environments.", true);
      chkEl.checked = !isChecked; // Revert the checkbox visually
      return;
    }

    this.showCustomConfirm(
      "Switch Environments?", 
      "Switching between Production and Sandbox will completely wipe this device's local memory to prevent cross-contamination.\n\nYou will need to click 'Sync System' afterward to download the correct database.", 
      () => {
        // Wipe the memory
        localStorage.removeItem('asp_wh_db');
        localStorage.removeItem('asp_session_archive');
        localStorage.removeItem('asp_allocations');
        localStorage.removeItem('asp_pending_new_items');
        localStorage.removeItem('asp_pending_updates');
        localStorage.removeItem('asp_last_cloud_sync');
        if(typeof DatabaseManager !== 'undefined') DatabaseManager.db = [];
        
        SessionManager.applyTestingModeVisuals(isChecked);

        chkEl.checked = isChecked;
        
        // Return home so they can sync
        if(document.getElementById('screenDevTools')) document.getElementById('screenDevTools').style.display = 'none';
        if(document.getElementById('screenSetup')) document.getElementById('screenSetup').style.display = 'block';
        
        setTimeout(() => alert("Environment switched successfully. Local memory wiped.\n\nPlease click 'Sync System' now."), 300);
      }
    );
    
    // Revert visually immediately until they confirm
    chkEl.checked = !isChecked; 
  },
  
  // POPULATE CUSTOMER REPORT SELECTOR FROM MASTER CUSTOMER LIST
  populateCustomerDropdown() {
    let select = document.getElementById('customerReportSelect');
    let subSelect = document.getElementById('subCustomerId'); // ✨ NEW
    if (!select) return;

    select.innerHTML = '<option value="">-- Select Customer Account --</option>';
    if (subSelect) subSelect.innerHTML = '<option value="">-- Link to Customer Account --</option>'; // ✨ NEW
    
    // Pull the clean, verified master customer list
    let custList = (typeof DatabaseManager !== 'undefined' && DatabaseManager.customers) 
      ? DatabaseManager.customers 
      : JSON.parse(localStorage.getItem('asp_wh_customers')) || [];

    let uniqueSet = new Set();
    
    let cleanList = custList
      .filter(c => c && c !== '+ Add Customer' && c.toUpperCase() !== 'SHELF' && c.toUpperCase() !== 'UNTAGGED')
      .map(c => c.trim().toUpperCase());

    cleanList.sort((a, b) => a.localeCompare(b)).forEach(cust => {
      if (!uniqueSet.has(cust)) {
        uniqueSet.add(cust);
        let opt = document.createElement('option');
        opt.value = cust;
        opt.textContent = cust;
        select.appendChild(opt);
        
        if (subSelect) {
            let subOpt = document.createElement('option');
            subOpt.value = cust; subOpt.textContent = cust;
            subSelect.appendChild(subOpt);
        }
      }
    });
    
    // ✨ NEW: Append + Add Customer to the subscriber dropdown and bind the listener dynamically
    if (subSelect) {
        let addOpt = document.createElement('option');
        addOpt.value = "+ Add Customer"; 
        addOpt.textContent = "+ Add Customer";
        subSelect.appendChild(addOpt);
        
        // Ensure the listener is dynamically bound so it triggers the popup window
        subSelect.onchange = function() {
            if (typeof DatabaseManager !== 'undefined') {
                DatabaseManager.handleSubscriberCustomerSelect(this.value);
            }
        };
    }
  },

  // ADVANCED MODE CONTROLLER
  toggleAdvancedMode(forceState = null) {
    let chk = document.getElementById('chkAdvancedMode');
    if (forceState !== null && chk) chk.checked = forceState;
    let isAdv = chk ? chk.checked : false;
    localStorage.setItem('asp_advanced_mode', isAdv ? 'true' : 'false');

    let elPreload = document.getElementById('rowPreloadToggle');
    if (elPreload) elPreload.style.display = isAdv ? 'block' : 'none';

    let elHub = document.getElementById('panelEnterpriseHub');
    if (elHub) elHub.style.display = isAdv ? 'block' : 'none';
    
    // ✨ Control Inbound Task Hub visibility with Advanced Mode
    let elInboundHub = document.getElementById('inboundTaskHub');
    let typeRadio = document.querySelector('input[name="sessionType"]:checked');
    let isShipment = typeRadio ? typeRadio.value === 'Shipment' : true;
    if (elInboundHub) {
        elInboundHub.style.display = (isAdv && isShipment) ? 'block' : 'none';
    }
    
    this.togglePreloadFeed();
  },

  togglePreloadFeed() {
    let preloadChk = document.getElementById('chkPreloadManifest');
    let feedPanel = document.getElementById('panelStagedFeed');
    let advChk = document.getElementById('chkAdvancedMode');
    
    if (feedPanel && preloadChk && advChk) {
      // Only show the feed if BOTH Advanced Mode AND the Pre-Load checkbox are checked
      feedPanel.style.display = (advChk.checked && preloadChk.checked) ? 'block' : 'none';
    }
  },

  // CUSTOMER BIN VIEWER MODAL
  openBinViewerModal() {
    let modal = document.getElementById('binViewerModal');
    
    // ✨ FIX: Removed the modal.remove() line so we don't destroy your HTML file!
    if (!modal) {
        console.error("binViewerModal HTML not found on page.");
        return;
    }

    // Fetch live allocations and filter out the internal damaged bin
    let allocations = JSON.parse(localStorage.getItem('asp_allocations')) || {};
    let customersWithStock = Object.keys(allocations).filter(c => c.toUpperCase() !== "ASP DAMAGED INVENTORY").sort();    

    // Build the HTML content
    let contentHtml = '';
    
    if (customersWithStock.length === 0) {
        contentHtml = `<div style="text-align:center; padding:20px; color:#777; font-style:italic;">No active reservations found. All customer bins are currently empty.</div>`;
    } else {
        customersWithStock.forEach(cust => {
            let items = allocations[cust];
            let totalItems = 0;
            let rowsHtml = '';
            
            // Build the item rows for this customer
            Object.keys(items).sort().forEach(ref => {
                let rawQty = typeof items[ref] === 'object' ? (items[ref].qty || 0) : (items[ref] || 0);
                let qty = parseInt(rawQty, 10) || 0; 
                
                if (qty <= 0) return;
                totalItems += qty;
                
                let dbItem = (typeof DatabaseManager !== 'undefined' && DatabaseManager.db) ? DatabaseManager.db.find(i => (i.sku || i.ref || '').toUpperCase() === ref.toUpperCase()) : null;
                let uom = dbItem ? (parseInt(dbItem.uomMult, 10) || 1) : 1;
                let displayQty = DatabaseManager.formatPackaging(qty, uom);

                let pendingPullQty = 0;
                if (typeof items[ref] === 'object' && Array.isArray(items[ref].details)) {
                    items[ref].details.forEach(d => {
                        if (String(d.pullStatus || '').toUpperCase().trim() === 'PENDING_PULL') {
                            pendingPullQty += (parseInt(d.qty, 10) || 0);
                        }
                    });
                }
                let pendingBadge = pendingPullQty > 0
                    ? `<span style="background:#fff3e0; color:#e65100; border:1px solid #ffcc80; font-size:0.7rem; font-weight:700; padding:1px 6px; border-radius:4px; margin-left:6px;">⏳ Pending Pull (${pendingPullQty})</span>`
                    : '';

                rowsHtml += `
                    <div style="display:flex; justify-content:space-between; align-items:center; padding:4px 0; border-bottom:1px dashed #ccc; font-size:0.85rem;">
                        <span style="font-weight:bold; color:#0277bd;">${ref}${pendingBadge}</span>
                        <span style="font-weight:bold; color:#333;">Qty: ${displayQty}</span>
                    </div>
                `;
            });

            let escCust = String(cust || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            let canManageBin = !(typeof AuthManager !== 'undefined' && (AuthManager.isGuest || (AuthManager.currentUser && AuthManager.currentUser.role === 'SALES')));

            // Wrap the customer's data in a collapsible accordion details block
            contentHtml += `
                <details style="background:#f9f9f9; border:1px solid #e0e0e0; border-radius:4px; margin-bottom:8px; padding:6px;">
                    <summary style="cursor:pointer; font-weight:bold; display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; outline:none;">
                        <span style="color:#0277bd; display:flex; align-items:center; gap:6px;"><i data-lucide="folder" style="width:16px; height:16px;"></i> ${cust}</span>
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                            <span class="badge-info" style="background:#f57f17; color:#fff;">${totalItems} Units</span>
                            ${canManageBin ? `
                              <button class="btn-small" style="background-color:#2e7d32; color:#fff; padding:2px 8px;" onclick="event.preventDefault(); event.stopPropagation(); SessionManager.openShipReservedModal('${escCust}')" title="Pack & Ship Reserved Items">📦 Ship</button>
                              <button class="btn-small" style="background-color:#0277bd; color:#fff; padding:2px 8px;" onclick="event.preventDefault(); event.stopPropagation(); SessionManager.openTransferReserveModal('${escCust}')" title="Reassign to Another Customer">🔁 Transfer</button>
                              <button class="btn-small" style="background-color:#d32f2f; color:#fff; padding:2px 8px;" onclick="event.preventDefault(); event.stopPropagation(); SessionManager.openUnreserveModal('${escCust}')">Un-Reserve</button>
                            ` : ''}
                        </div>
                    </summary>
                    <div style="padding-top:8px; margin-top:6px; border-top:2px solid #0277bd;">
                        ${rowsHtml}
                    </div>
                </details>
            `;
        });
    }

    // Render the Modal safely into the existing HTML structure
    document.getElementById('binViewerContent').innerHTML = contentHtml;
    document.getElementById('binViewerModal').style.display = 'flex';
    if (typeof lucide !== 'undefined') lucide.createIcons();
  },

  openDamagedBinViewerModal() {
    let modal = document.getElementById('damagedBinViewerModal');
    if (modal) modal.remove();

    let allocations = JSON.parse(localStorage.getItem('asp_allocations')) || {};
    let damagedItems = allocations["ASP DAMAGED INVENTORY"] || {};
    let totalItems = 0;
    let rowsHtml = '';

    Object.keys(damagedItems).sort().forEach(ref => {
        let data = damagedItems[ref];
        if (data.details && data.details.length > 0) {
            data.details.forEach(det => {
                if (det.qty > 0) {
                    totalItems += det.qty;
                    rowsHtml += `
                      <div style="padding:8px 0; border-bottom:1px dashed #ccc; font-size:0.85rem;">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                          <span style="font-weight:bold; color:#c62828;">${ref}</span>
                          <div style="display:flex; align-items:center; gap:8px;">
                            <span style="font-weight:bold; color:#333;">Qty: ${det.qty}</span>${(AuthManager.currentUser && AuthManager.currentUser.role !== 'SALES' && AuthManager.currentUser.role !== 'GUEST') 
                                ? `<button class="btn-small" style="background-color:#d32f2f; color:#fff; padding:2px 8px; font-size:0.7rem;" onclick="SessionManager.openUnreserveModal('ASP DAMAGED INVENTORY')">Un-Reserve</button>` 
                                : ''}
                          </div>
                        </div>
                        <div style="display:flex; justify-content:space-between; font-size:0.75rem; color:#555;">
                          <span>Lot: ${det.lot} | Exp: ${det.exp}</span>
                          <span style="font-style:italic;">Note: ${det.orderNum || 'None'}</span>
                        </div>
                      </div>`;
                  }
            });
        }
    });

    let contentHtml = totalItems === 0 
      ? `<div style="text-align:center; padding:20px; color:#777; font-style:italic;">No damaged items currently recorded.</div>`
      : rowsHtml;

    modal = document.createElement('div');
    modal.id = 'damagedBinViewerModal';
    modal.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.85); z-index:99990; display:flex; justify-content:center; align-items:center; padding:15px; box-sizing:border-box;';
    
    modal.innerHTML = `
      <div style="background:#fff; border-radius:8px; width:100%; max-width:500px; max-height:85vh; display:flex; flex-direction:column; padding:20px; box-shadow:0 4px 20px rgba(0,0,0,0.5);">
        <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #c62828; padding-bottom:8px; margin-bottom:15px; flex-shrink:0;">
          <h3 style="margin:0; color:#c62828;">⚠️ Damaged Inventory (${totalItems} Units)</h3>
          <button onclick="document.getElementById('damagedBinViewerModal').remove()" style="background:none; border:none; font-size:1.5rem; cursor:pointer;">&times;</button>
        </div>
        <div style="overflow-y:auto; flex-grow:1; padding-right:4px;">
            ${contentHtml}
        </div>
        <div style="margin-top:15px; display:flex; justify-content:space-between; flex-shrink:0; border-top:1px solid #eee; padding-top:12px;">
            <button class="btn-small btn-auto" style="background:#0277bd; color:#fff; padding:8px 16px;" onclick="UIManager.exportDamagedItemsCSV()">📥 Export CSV</button>
            <button class="btn-small btn-cancel" style="padding:8px 16px;" onclick="document.getElementById('damagedBinViewerModal').remove()">Close Viewer</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  },

  exportDamagedItemsCSV() {
    let allocations = JSON.parse(localStorage.getItem('asp_allocations')) || {};
    let damagedItems = allocations["ASP DAMAGED INVENTORY"] || {};
    
    let csvContent = "REF/SKU,QUANTITY,LOT,EXPIRATION,NOTE/REASON\r\n";
    let hasData = false;

    Object.keys(damagedItems).sort().forEach(ref => {
        let data = damagedItems[ref];
        if (data.details && data.details.length > 0) {
            data.details.forEach(det => {
                if (det.qty > 0) {
                    hasData = true;
                    let safeNote = String(det.orderNum || '').replace(/"/g, '""');
                    csvContent += `"${ref}",${det.qty},"${det.lot}","${det.exp}","${safeNote}"\r\n`;
                }
            });
        }
    });

    if (!hasData) {
        alert("No damaged items to export.");
        return;
    }

    let dateStr = new Date().toLocaleDateString().replace(/\//g, '.');
    this.triggerShareOrDownload(csvContent, `ASP_Damaged_Items_${dateStr}.csv`, 'text/csv');
  },

  loadSavedAdvancedMode() {
    let saved = localStorage.getItem('asp_advanced_mode') === 'true';
    let chk = document.getElementById('chkAdvancedMode');
    if (chk) chk.checked = saved;
    this.toggleAdvancedMode();
  },
  
  // QUICK LOOKUP UTILITY MODAL
  openQuickLookupModal() {
    document.getElementById('quickLookupInput').value = '';
    document.getElementById('quickLookupResult').innerHTML = '<div style="text-align:center; color:#777; padding:20px;">Scan or type a REF/GTIN above to inspect database records.</div>';
    document.getElementById('quickLookupModal').style.display = 'flex';
    document.getElementById('quickLookupInput').focus();
  },

  executeQuickLookup() {
    let query = document.getElementById('quickLookupInput').value.trim();
    let resContainer = document.getElementById('quickLookupResult');
    if (!query) return;

    let clean = query.replace(/^\][a-zA-Z0-9]{2}/, '').replace(/[\(\)]/g, '').replace(/[\x00-\x1F\x7F-\x9F]/g, '').trim();
    let extractedGtin = "";
    let idx = 0;
    while (idx < clean.length) {
      if (clean.substring(idx, idx + 2) === "17" && clean.length - idx >= 8 && /^\d{6}$/.test(clean.substring(idx + 2, idx + 8))) {
        let testMm = parseInt(clean.substring(idx + 4, idx + 6), 10);
        if (testMm >= 1 && testMm <= 12) { idx += 8; } else { idx++; }
      } else if (clean.substring(idx, idx + 2) === "01" && clean.length - idx >= 16 && /^\d{14}$/.test(clean.substring(idx + 2, idx + 16))) {
        extractedGtin = clean.substring(idx + 2, idx + 16); idx += 16;
      } else if (clean.substring(idx, idx + 2) === "10") { break;
      } else if (/^\d{12,14}$/.test(clean)) { extractedGtin = clean; break;
      } else { idx++; }
    }
    
    let searchRef = extractedGtin ? "" : clean;
    let searchGtin = extractedGtin ? extractedGtin : "";

    let item;
    try {
        item = InventoryEngine.lookupAndNormalize(searchRef, searchGtin, DatabaseManager.db);
        if (!item) throw new Error("Item not found"); 
    } catch (e) {
        // ✨ FIX: Enforced inline color for the span/div to prevent Dark Mode from overriding it to white
        resContainer.innerHTML = `<div style="background:#ffebee; padding:12px; border-radius:4px; text-align:center; box-shadow:0 1px 3px rgba(0,0,0,0.1);">
                                    <strong style="color:#c62828 !important;">No Match Found</strong><br>
                                    <span style="color:#c62828 !important;">REF or GTIN "${query}" does not exist in the local catalog.</span>
                                  </div>`;
        return;
    }

    // ✨ NEW: Family Gathering Logic
    let family = [];
    let isChild = item.parentRef && parseInt(item.uomMult, 10) > 1;
    let parentSku = isChild ? DatabaseManager.getCleanParentRef(item).toUpperCase() : DatabaseManager.getItemSku(item);
    
    let parentItem = DatabaseManager.db.find(i => DatabaseManager.getItemSku(i) === parentSku);
    if (parentItem) family.push(parentItem);
    
    let children = DatabaseManager.db.filter(i => DatabaseManager.getCleanParentRef(i).toUpperCase() === parentSku && parseInt(i.uomMult, 10) > 1);
    family = family.concat(children);
    
    if (family.length === 0) family.push(item);
    
    let uniqueFamily = [];
    let seenRefs = new Set();
    family.forEach(f => {
        let s = DatabaseManager.getItemSku(f);
        if (!seenRefs.has(s)) { seenRefs.add(s); uniqueFamily.push(f); }
    });

    // ✨ NEW: Filter for Box Variants Only
    let showBoxOnly = document.getElementById('chkFilterBoxVariantsOnly') && document.getElementById('chkFilterBoxVariantsOnly').checked;
    if (showBoxOnly) {
        uniqueFamily = uniqueFamily.filter(f => parseInt(f.uomMult, 10) > 1);
    }

    // ✨ FIX 1: Filter out items that have absolutely zero physical or reserved stock,
    // BUT allow Box/Bundle variants to pass through if they have calculated true availability!
    uniqueFamily = uniqueFamily.filter(f => {
        let oh = parseInt(f.onHand || f.TotalQty, 10) || 0;
        let res = parseInt(f.reservedQty, 10) || 0;
        
        let isBundle = f.parentRef && parseInt(f.uomMult, 10) > 1;
        let trueAvail = 0;
        let parentHasStock = false;
        if (isBundle && typeof DatabaseManager !== 'undefined') {
            trueAvail = DatabaseManager.getTrueAvailability(f);
            let pSku = DatabaseManager.getCleanParentRef(f).toUpperCase();
            let pItem = DatabaseManager.db.find(i => DatabaseManager.getItemSku(i) === pSku);
            if (pItem && ((parseInt(pItem.onHand || pItem.TotalQty, 10) || 0) > 0 || (parseInt(pItem.reservedQty, 10) || 0) > 0)) {
                parentHasStock = true;
            }
        }
        
        return (oh > 0 || res > 0 || trueAvail > 0 || parentHasStock);
    });

    if (uniqueFamily.length === 0) {
         resContainer.innerHTML = `<div style="background:#ffebee; color:#c62828; padding:12px; border-radius:4px; text-align:center;"><strong>Out of Stock</strong><br>We do not have any inventory or active reservations for this item.</div>`;
         return;
    }

    // ✨ RESTORED: Restock Logic Check
    let localRequests = JSON.parse(localStorage.getItem('asp_restock_requests')) || { date: new Date().toLocaleDateString(), refs: [] };
    if (localRequests.date !== new Date().toLocaleDateString()) {
        localRequests = { date: new Date().toLocaleDateString(), refs: [] }; // Reset if it's a new day
    }
    
    // Check if any item in the displayed family has a pending restock
    let hasPendingRestock = uniqueFamily.some(f => localRequests.refs.includes(DatabaseManager.getItemSku(f)));
    let badge = document.getElementById('restockPendingBadge');
    if (badge) badge.style.display = hasPendingRestock ? 'flex' : 'none';

    let htmlOutput = '';
    let isAdmin = AuthManager.currentUser && AuthManager.currentUser.isAdmin;
    
    uniqueFamily.forEach((famItem) => {
        let ref = DatabaseManager.getItemSku(famItem);
        let displayRef = famItem.displayAlias ? famItem.displayAlias : ref;
        let mfr = DatabaseManager.getItemVendor(famItem) || 'UNKNOWN';
        let desc = DatabaseManager.getItemDesc(famItem) || 'No description available.';
        let price = famItem.price || '$0.00';
        let cost = isAdmin ? (famItem.cost || '$0.00') : '<span style="color:#999; font-style:italic;">Admin Only</span>';
        
        let dbOnHand = parseInt(famItem.onHand || famItem.TotalQty, 10) || 0;
        let dbReserved = parseInt(famItem.reservedQty, 10) || 0;
        let dbAvailable = dbOnHand - dbReserved;
        let dbShelf = famItem.shelf || 'Unassigned'; 
        
        let uom = parseInt(famItem.uomMult, 10) || 1;
        let displayOnHand = DatabaseManager.formatPackaging(dbOnHand, uom);
        let displayAvailable = DatabaseManager.formatPackaging(dbAvailable, uom);
        
        let isBoxOnlyLabel = DatabaseManager.isBoxOnly(famItem) ? `<span style="background-color:#e65100; color:#fff; padding:2px 6px; border-radius:4px; font-size:0.7rem; font-weight:bold; margin-left:8px;">BOX ONLY</span>` : '';
        
        htmlOutput += `
          <div style="background:var(--raw-bg, #f9f9f9); border:1px solid var(--border-color, #e0e0e0); border-radius:6px; padding:12px; margin-bottom: 12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                <div style="font-size:1.1rem; font-weight:bold; color:var(--heading-color, #00796b);">REF: ${displayRef} ${isBoxOnlyLabel}</div>
                
                <!-- ✨ NEW: Inline Restock Button specifically for this variant -->
                <div style="display:flex; align-items:center; gap:10px;">
                    <button onclick="UIManager.requestItemRestock('${ref}')" style="background:#f57f17; color:#fff; border:none; padding:3px 8px; border-radius:4px; font-size:0.75rem; font-weight:bold; cursor:pointer; box-shadow:0 1px 3px rgba(0,0,0,0.2);">🔔 Restock</button>
                    <div style="font-size:0.8rem; font-weight:bold; color:var(--text-main, #555);">UOM: ${uom > 1 ? `Box of ${uom}` : 'Each'}</div>
                </div>
            </div>
            <div style="font-size:0.85rem; color:var(--text-main, #555); margin-bottom:8px;">
                Manufacturer: <strong>${mfr}</strong> | Shelf: <strong style="color:var(--heading-color, #0277bd);">${dbShelf}</strong>
            </div>
            <div style="font-size:0.85rem; color:var(--text-main, #333); margin-bottom:10px;">${desc}</div>
            
            <div style="background:var(--card-bg, #fff); border:1px solid var(--border-color, #ccc); border-radius:4px; padding:8px; margin-bottom:12px; font-size:0.85rem;">
              <div style="display:flex; justify-content:space-between; margin-bottom: 6px;">
                <span style="color:var(--text-main, #555);">Selling Price: <strong style="color:#2e7d32;">${price}</strong></span>
                <span style="color:var(--text-main, #555);">Unit Cost: <strong>${cost}</strong></span>
              </div>
              <div style="display:flex; justify-content:space-between; padding-top: 6px; border-top: 1px dashed var(--border-color, #eee);">
                <span style="color:var(--text-main, #555);">RM Price: <strong>${famItem.revMedPrice || ''}</strong></span>
                <span style="color:var(--text-main, #555);">DM Price: <strong>${famItem.dotMedPrice || ''}</strong></span>
                <span style="color:var(--text-main, #555);">VC Price: <strong>${famItem.vetcovePrice || ''}</strong></span>
              </div>
            </div>

            <div style="font-weight:bold; font-size:0.85rem; color:var(--heading-color, #0277bd); margin-bottom:6px; display:flex; justify-content:space-between;">
              <span>Total On-Hand: ${displayOnHand}</span>
              <span style="color:${dbAvailable > 0 ? '#2e7d32' : '#c62828'};">Available to Sell: ${displayAvailable}</span>
            </div>
            <div id="quickLookupLotBox_${ref}" style="text-align:center; padding:10px; color:var(--heading-color, #00796b); font-weight:bold;">⏳ Querying Live Cloud Ledger...</div>
          </div>
        `;
    });
    
    resContainer.innerHTML = htmlOutput;
    
    // ✨ NEW: Fetch Lot Data for each member of the family
    uniqueFamily.forEach((famItem, index) => {
       let ref = DatabaseManager.getItemSku(famItem);
       let isBundle = famItem.parentRef && parseInt(famItem.uomMult, 10) > 1;
       
       let uomMult = parseInt(famItem.uomMult, 10) || 1;
       let trueAvail = typeof DatabaseManager !== 'undefined' ? DatabaseManager.getTrueAvailability(famItem) : 0;
       
       let dbOnHand = parseInt(famItem.onHand || famItem.TotalQty, 10) || 0;
       let dbReserved = parseInt(famItem.reservedQty, 10) || 0;

       // ✨ NEW: If there is a Box variant below this Each variant, print an "OR" divider above it
       if (index > 0) {
           let dividerHtml = `<div style="text-align:center; padding:10px 0; margin-bottom:12px; position:relative;">
               <hr style="border:0; border-top:1px dashed #7b1fa2; position:absolute; top:50%; width:100%; z-index:1;">
               <span style="background:var(--raw-bg, #f9f9f9); padding:0 15px; color:#7b1fa2; font-weight:bold; position:relative; z-index:2; text-transform:uppercase; font-size:14px;">OR</span>
           </div>`;
           let prevBox = document.getElementById(`quickLookupLotBox_${DatabaseManager.getItemSku(uniqueFamily[index-1])}`);
           if (prevBox) prevBox.insertAdjacentHTML('afterend', dividerHtml);
       }

       if (dbOnHand > 0 || dbReserved > 0 || trueAvail > 0) {
         fetch(`${SessionManager.getActiveArchiveUrl()}?action=GET_EXP_TRACK&t=${Date.now()}`)
           .then(res => res.text())
           .then(text => {
             let responseData = JSON.parse(text);
             if (responseData.status !== "success" || !responseData.data) throw new Error("Failed");

             let lotRows = '';
             let shelf = famItem.shelf ? famItem.shelf : '--';
             let targetRefForLots = isBundle ? DatabaseManager.getCleanParentRef(famItem).toUpperCase() : String(ref).trim().toUpperCase();
             let canRemoteReserve = (typeof AuthManager !== 'undefined' && AuthManager.currentUser && !AuthManager.isGuest);

             // Build live allocated-by-lot map across all customers + damaged so nobody can double-reserve a lot
             let allocatedByLot = {};
             let liveAllocs = JSON.parse(localStorage.getItem('asp_allocations') || '{}');
             const normExp = (v) => {
               let s = String(v || '').trim();
               if (!s || s === 'N/A' || s === 'NA' || s === 'NO_EXP') return '';
               return s.includes('T') ? s.split('T')[0] : s;
             };
             Object.keys(liveAllocs).forEach(cKey => {
               let bucket = liveAllocs[cKey] && liveAllocs[cKey][targetRefForLots];
               if (bucket && Array.isArray(bucket.details)) {
                 bucket.details.forEach(det => {
                   let dLot = String(det.lot || '').toUpperCase().trim();
                   let dExp = normExp(det.exp);
                   let dQty = parseInt(det.qty, 10) || 0;
                   if (dQty > 0) {
                     let k = `${dLot}|${dExp}`;
                     allocatedByLot[k] = (allocatedByLot[k] || 0) + dQty;
                   }
                 });
               }
             });
             
             // Filter out 0, null, blank, and NaN quantities
             let activeLots = responseData.data.filter(row => {
                 let rRef = String(row['REF / SKU'] || "").trim().toUpperCase();
                 if (rRef !== targetRefForLots) return false;
                 let qVal = parseInt(row['QTY'], 10);
                 if (isNaN(qVal) || qVal <= 0) return false;
                 if (isBundle && qVal < uomMult) return false;
                 return true;
             });
             
             let totalBoxesBuilt = 0;
             let totalEachesMovedToBoxes = 0;
             let boxUomForMath = 1;
             
             if (!isBundle) {
                 let hasBoxChild = uniqueFamily.some(child => child.parentRef && DatabaseManager.getCleanParentRef(child).toUpperCase() === targetRefForLots);
                 if (hasBoxChild) {
                     let boxChild = uniqueFamily.find(child => child.parentRef && DatabaseManager.getCleanParentRef(child).toUpperCase() === targetRefForLots);
                     boxUomForMath = parseInt(boxChild.uomMult, 10) || 1;
                 }
             }

             const esc = (v) => String(v || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");

             let totalTrackedUnits = 0;
             let reservedOnTrackedLots = 0;

             activeLots.sort((a,b) => new Date(a['EXP DATE']) - new Date(b['EXP DATE'])).forEach(l => {
               let originalQty = parseInt(l['QTY'], 10);
               let displayQty = originalQty;
               totalTrackedUnits += originalQty;

               let lotStr = String(l['LOT'] || '').toUpperCase().trim();
               let expStr = normExp(l['EXP DATE']);
               let reservedOnLot = allocatedByLot[`${lotStr}|${expStr}`] || 0;
               reservedOnTrackedLots += Math.min(originalQty, reservedOnLot);
               let unreservedUnits = Math.max(0, originalQty - reservedOnLot);
               let unreservedDisplayQty = unreservedUnits;
               
               if (isBundle) {
                   displayQty = Math.floor(originalQty / uomMult);
                   totalBoxesBuilt += displayQty;
                   unreservedDisplayQty = Math.floor(unreservedUnits / uomMult);
               } else {
                   if (boxUomForMath > 1) {
                       let boxesItCanBuild = Math.floor(originalQty / boxUomForMath);
                       displayQty = originalQty - (boxesItCanBuild * boxUomForMath);
                       totalEachesMovedToBoxes += (boxesItCanBuild * boxUomForMath);
                       let unresBoxes = Math.floor(unreservedUnits / boxUomForMath);
                       unreservedDisplayQty = unreservedUnits - (unresBoxes * boxUomForMath);
                   }
               }
               
               if (displayQty > 0 || unreservedDisplayQty > 0) {
                   let actionCell = '';
                   if (canRemoteReserve && unreservedDisplayQty > 0) {
                       let displayRefName = famItem.displayAlias ? famItem.displayAlias : ref;
                       actionCell = `<button onclick="UIManager.openRemoteReserveModal('${esc(targetRefForLots)}', '${esc(displayRefName)}', '${esc(l['LOT'])}', '${esc(l['EXP DATE'])}', ${unreservedDisplayQty}, ${isBundle ? uomMult : 1}, ${isBundle ? 'true' : 'false'}, '${esc(shelf)}')" style="background:#f57f17; color:#fff; border:none; padding:3px 7px; border-radius:4px; font-size:0.72rem; font-weight:700; cursor:pointer; white-space:nowrap;">🚩 Reserve</button>`;
                   } else if (canRemoteReserve) {
                       actionCell = `<span style="font-size:0.7rem; color:#888; font-style:italic;">Reserved</span>`;
                   }

                   lotRows += `
                     <tr style="border-bottom:1px solid var(--border-color, #eee);">
                       <td style="padding:4px; color:var(--text-main, #333);"><strong>${l['LOT']}</strong></td>
                       <td style="padding:4px; color:var(--text-main, #333);">${l['EXP DATE']}</td>
                       <td style="padding:4px; text-align:center; font-weight:bold; color:var(--heading-color, #0277bd);">${unreservedDisplayQty}${reservedOnLot > 0 ? ` <span style="font-size:0.7rem; color:#888; font-weight:normal;">(${displayQty})</span>` : ''}</td>
                       <td style="padding:4px; text-align:right; font-size:0.75rem; color:var(--text-main, #555); font-weight:bold;">${shelf}</td>
                       ${canRemoteReserve ? `<td style="padding:4px; text-align:right;">${actionCell}</td>` : ''}
                     </tr>`;
               }
             });

             // Fallback row for valid physical stock without Lot/Exp tracking in EXP_TRACK (e.g. non-expiring instruments like 71111579)
             if (!isBundle) {
               let untrackedTotal = Math.max(0, dbOnHand - totalTrackedUnits);
               if (untrackedTotal > 0) {
                 let reservedUntracked = Math.max(allocatedByLot['|'] || 0, Math.max(0, dbReserved - reservedOnTrackedLots));
                 let untrackedAvail = Math.max(0, untrackedTotal - reservedUntracked);
                 let displayRefName = famItem.displayAlias ? famItem.displayAlias : ref;
                 let actionCell = '';
                 if (canRemoteReserve && untrackedAvail > 0) {
                   actionCell = `<button onclick="UIManager.openRemoteReserveModal('${esc(targetRefForLots)}', '${esc(displayRefName)}', 'NO_LOT', 'NO_EXP', ${untrackedAvail}, 1, false, '${esc(shelf)}')" style="background:#f57f17; color:#fff; border:none; padding:3px 7px; border-radius:4px; font-size:0.72rem; font-weight:700; cursor:pointer; white-space:nowrap;">🚩 Reserve</button>`;
                 } else if (canRemoteReserve) {
                   actionCell = `<span style="font-size:0.7rem; color:#888; font-style:italic;">Reserved</span>`;
                 }

                 lotRows += `
                   <tr style="border-bottom:1px solid var(--border-color, #eee);">
                     <td style="padding:4px; color:var(--text-main, #555); font-style:italic;">No Lot</td>
                     <td style="padding:4px; color:var(--text-main, #555); font-style:italic;">No Exp</td>
                     <td style="padding:4px; text-align:center; font-weight:bold; color:var(--heading-color, #0277bd);">${untrackedAvail}${reservedUntracked > 0 ? ` <span style="font-size:0.7rem; color:#888; font-weight:normal;">(${untrackedTotal})</span>` : ''}</td>
                     <td style="padding:4px; text-align:right; font-size:0.75rem; color:var(--text-main, #555); font-weight:bold;">${shelf}</td>
                     ${canRemoteReserve ? `<td style="padding:4px; text-align:right;">${actionCell}</td>` : ''}
                   </tr>`;
               }
             }

             let emptyMessage = isBundle
               ? `<div style="font-size:0.8rem; color:var(--text-main, #777); font-style:italic; padding:10px;">Insufficient matching Lot/Exp combinations to formulate a complete sealed Box.</div>`
               : `<div style="font-size:0.8rem; color:var(--text-main, #777); font-style:italic; padding:10px;">Physical inventory exists, but no lot tracking data was found.</div>`;

             let box = document.getElementById(`quickLookupLotBox_${ref}`);
             if (box) {
               let disclaimerHtml = isBundle ? `<div style="font-size:0.75rem; color:#d84315; font-style:italic; padding:6px 0; text-align:center;">*Note: Sets displayed below may be hand-packed in loose packaging.</div>` : '';
               
               box.innerHTML = lotRows 
                 ? `${disclaimerHtml}<table style="width:100%; border-collapse:collapse; font-size:0.8rem; background:var(--card-bg, #fff); border:1px solid var(--border-color, #ddd); margin-top:8px;">
                      <tr style="background:var(--raw-bg, #eee); text-align:left;">
                        <th style="padding:4px; color:var(--text-main, #333);">Lot</th>
                        <th style="padding:4px; color:var(--text-main, #333);">Exp</th>
                        <th style="padding:4px; text-align:center; color:var(--text-main, #333);">Avail</th>
                        <th style="padding:4px; text-align:right; color:var(--text-main, #333);">Shelf</th>
                        ${canRemoteReserve ? `<th style="padding:4px; text-align:right; color:var(--text-main, #333);">Action</th>` : ''}
                      </tr>
                      ${lotRows}
                    </table>`
                 : emptyMessage;
               
               box.style.textAlign = 'left';
               box.style.padding = '0';
               
               // ✨ NEW: Dynamically update the Top Headers so they reflect the true math!
               let headerBlock = box.previousElementSibling;
               if (headerBlock) {
                   if (isBundle) {
                       let boxAvail = Math.min(totalBoxesBuilt, trueAvail);
                       headerBlock.innerHTML = `
                         <span style="color:#0277bd;">Total On-Hand: ${totalBoxesBuilt}</span>
                         <span style="color:${boxAvail > 0 ? '#2e7d32' : '#c62828'};">Available to Sell: ${boxAvail}</span>
                       `;
                   } else {
                       if (boxUomForMath > 1) {
                           let rawTotal = parseInt(famItem.onHand || famItem.TotalQty, 10) || 0;
                           let rawAvail = rawTotal - (parseInt(famItem.reservedQty, 10) || 0);
                           
                           // Calculate the remaining eaches after full boxes were extracted
                           let newTotal = rawTotal - totalEachesMovedToBoxes;
                           let newAvail = Math.max(0, rawAvail - totalEachesMovedToBoxes);
                           
                           headerBlock.innerHTML = `
                             <span style="color:#0277bd;">Total On-Hand: ${newTotal}</span>
                             <span style="color:${newAvail > 0 ? '#2e7d32' : '#c62828'};">Available to Sell: ${newAvail}</span>
                           `;
                       }
                   }
               }
             }
           }).catch(err => {
             let box = document.getElementById(`quickLookupLotBox_${ref}`);
             if (box) box.innerHTML = `<span style="color:#c62828;">⚠️ Cloud ledger unreachable.</span>`;
           });
       } else {
         let box = document.getElementById(`quickLookupLotBox_${ref}`);
         if (box) {
           box.innerHTML = `<div style="font-size:0.8rem; color:var(--text-main, #777); font-style:italic; padding:10px;">No physical inventory available to track.</div>`;
           box.style.padding = '0';
         }
       }
    });
  },

  requestItemRestock(overrideRef = null) {
    let ref = "";
    
    // ✨ FIX: Intelligently locate the REF based on which modal is currently active!
    if (typeof overrideRef === 'string' && overrideRef.trim() !== '') {
        // Triggers if you click the new mini buttons directly on the cards
        ref = overrideRef.trim().toUpperCase();
    } else if (document.getElementById('quickLookupModal') && document.getElementById('quickLookupModal').style.display !== 'none') {
        // Triggers if you click the big orange button: grabs the primary item on screen
        let firstCard = document.querySelector('#quickLookupResult div[id^="quickLookupLotBox_"]');
        if (firstCard) {
            ref = firstCard.id.replace('quickLookupLotBox_', '').trim().toUpperCase();
        } else {
            let qInput = document.getElementById('quickLookupInput');
            if (qInput) ref = qInput.value.trim().toUpperCase();
        }
    } else if (document.getElementById('itemEditModal') && document.getElementById('itemEditModal').style.display === 'flex') {
        ref = document.getElementById('modalRef').value.trim().toUpperCase();
    } else {
        let refInp = document.getElementById('refInput');
        if (refInp) ref = refInp.value.trim().toUpperCase();
    }

    if (!ref) {
        this.showCustomAlert("Notice", "Could not identify which item to restock.");
        return;
    }

    let localRequests = JSON.parse(localStorage.getItem('asp_restock_requests')) || { date: new Date().toLocaleDateString(), refs: [] };
    
    // Safety check: Don't let them submit it twice
    if (localRequests.refs.includes(ref)) {
       this.showCustomAlert("Already Requested", `A restock request for ${ref} is already pending and will be sent to the Procurement team at the end of the day.`);
       return;
    }

    this.showCustomConfirm("Request Restock", `Are you sure you want to flag ${ref} for restocking?\n\nThis will instantly alert the procurement team at the end of the day.`, async () => {
        let btn = document.getElementById('btnRequestRestock');
        let origText = btn.textContent;
        if (btn) { btn.textContent = "⏳ Sending..."; btn.disabled = true; }
        
        let userName = (typeof AuthManager !== 'undefined' && AuthManager.currentUser) ? AuthManager.currentUser.name : "Operator";
        
        try {
            // Fire API payload to Apps Script (we will build this backend function next!)
            await fetch(ApiManager.getActiveArchiveUrl(), {
                method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({
                    action: "LOG_RESTOCK_REQUEST",
                    payload: { ref: ref, user: userName }
                })
            });
            
            // Save to local cache so the red dot stays visible all day
            localRequests.refs.push(ref);
            localStorage.setItem('asp_restock_requests', JSON.stringify(localRequests));
            
            // Update UI
            let badge = document.getElementById('restockPendingBadge');
            if (badge) badge.style.display = 'flex';
            this.showCustomAlert("Success", `✅ Restock request for ${ref} has been queued!`);
            
        } catch (err) {
            alert("Network Error: " + err.message);
        } finally {
            if (btn) { btn.textContent = origText; btn.disabled = false; }
        }
    });
  },

  openStocktakeModal() {
    document.getElementById('stocktakeModal').style.display = 'flex';
  },

  closeStocktakeModal() {
    document.getElementById('stocktakeModal').style.display = 'none';
  },

  loadSavedTheme() {
    let savedTheme = localStorage.getItem('asp_app_theme') || 'slate';
    this.changeAppTheme(savedTheme);
  },

  changeAppTheme(themeName) {
    document.body.classList.remove('theme-sage', 'theme-gold', 'theme-slate', 'theme-twilight');
    document.body.classList.add(`theme-${themeName}`);
    localStorage.setItem('asp_app_theme', themeName);
    let sel = document.getElementById('themeSelect');
    if (sel) sel.value = themeName;
    this.transmitUserPrefsToCloud(); // ✨ NEW
  },

  changeFontSize(sizeVal) {
    document.body.classList.remove('font-small', 'font-medium', 'font-large');
    document.body.classList.add(`font-${sizeVal}`);
    localStorage.setItem('asp_font_size', sizeVal);
    let sel = document.getElementById('fontSizeSelect');
    if (sel) sel.value = sizeVal;
    this.transmitUserPrefsToCloud(); // ✨ NEW
  },

  // Silently syncs preferences to the DB without interrupting the user
  transmitUserPrefsToCloud() {
    let email = (typeof AuthManager !== 'undefined' && AuthManager.currentUser) ? AuthManager.currentUser.email : null;
    if (!email) return;

    let theme = localStorage.getItem('asp_app_theme') || 'twilight';
    let font = localStorage.getItem('asp_font_size') || 'large';

    let payload = { action: "SAVE_USER_PREFS", payload: { email: email, theme: theme, font: font } };
    
    if (typeof SessionManager !== 'undefined' && SessionManager.getActiveArchiveUrl()) {
        fetch(SessionManager.getActiveArchiveUrl(), { 
            method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(payload) 
        }).catch(e => console.warn("Background pref sync failed."));
    }
  },

  loadFontPreference() {
    let savedSize = localStorage.getItem('asp_font_size') || 'medium';
    document.body.classList.remove('font-small', 'font-medium', 'font-large');
    document.body.classList.add(`font-${savedSize}`);
    let fontSelect = document.getElementById('fontSizeSelect');
    if (fontSelect) fontSelect.value = savedSize;
  },

  toggleSessionType() {
    const checkedRadio = document.querySelector('input[name="sessionType"]:checked');
    const type = checkedRadio ? checkedRadio.value : 'Shipment';
    
    document.getElementById('rowSupplier').style.display = type === 'Shipment' ? 'flex' : 'none';
    document.getElementById('rowCustomer').style.display = type === 'Order' ? 'flex' : 'none';
    document.getElementById('rowProcess').style.display = type === 'Order' ? 'flex' : 'none';
    
    // ✨ Toggle active highlight on the Segmented Control buttons
    let segShip = document.getElementById('segShipment');
    let segOrd = document.getElementById('segOrder');
    if (segShip && segOrd) {
      segShip.classList.toggle('active', type === 'Shipment');
      segOrd.classList.toggle('active', type === 'Order');
    }

    // Reset order details and partner fields when switching modes
    let orderInput = document.getElementById('orderDetailsInput');
    if (orderInput) orderInput.value = "";
    
    let supSelect = document.getElementById('supplierSelect');
    if (supSelect) supSelect.value = "";
    
    let custSelect = document.getElementById('customerSelect');
    if (custSelect) custSelect.value = "";

    if (typeof ShippingManager !== 'undefined' && typeof ShippingManager.toggleInboundTaskHub === 'function') {
      ShippingManager.toggleInboundTaskHub(type);
    }
  },

  formatExpDate(inputEl) {
    let val = inputEl.value.replace(/\D/g, ''); 
    if (!val) return;
    if(val.length >= 8) {
        let mm = val.substring(0,2), dd = val.substring(2,4), yyyy = val.substring(4,8);
        if (parseInt(val.substring(0,4)) > 1900) { yyyy = val.substring(0,4); mm = val.substring(4,6); dd = val.substring(6,8); }
        inputEl.value = `${yyyy}-${mm}-${dd}`;
    } else if (val.length === 6) {
        let yy = val.substring(4,6);
        let year = parseInt(yy) < 50 ? (2000 + parseInt(yy)) : (1900 + parseInt(yy));
        inputEl.value = `${year}-${val.substring(0,2)}-${val.substring(2,4)}`;
    }
    this.evaluateFieldAttention();
  },

  toggleNA(fieldId, chkId) {
    let field = document.getElementById(fieldId);
    let chk = document.getElementById(chkId);
    if (!field || !chk) return;
    if (chk.checked) { field.value = "N/A"; field.readOnly = true; field.classList.remove('needs-attention'); } 
    else { field.value = ""; field.readOnly = false; field.classList.add('needs-attention'); }
    this.evaluateFieldAttention();
  },

  toggleItemNote() {
    let chk = document.getElementById('chkItemNote');
    let row = document.getElementById('rowItemNote');
    if (chk && row) { row.style.display = chk.checked ? 'flex' : 'none'; if (!chk.checked) document.getElementById('itemNoteInput').value = ""; }
  },

  toggleSessionNote() {
    let chk = document.getElementById('chkSessionNote');
    let row = document.getElementById('rowSessionNote');
    if (chk && row) { row.style.display = chk.checked ? 'block' : 'none'; if (!chk.checked) document.getElementById('sessionNoteInput').value = ""; }
  },

  evaluateFieldAttention() {
    [{ el: document.getElementById('gtinInput'), chk: document.getElementById('chkNaGtin') },
     { el: document.getElementById('lotInput'), chk: document.getElementById('chkNaLot') },
     { el: document.getElementById('expInput'), chk: document.getElementById('chkNaExp') },
     { el: document.getElementById('refInput'), chk: null },
     { el: document.getElementById('vendorSelect'), chk: null }
    ].forEach(obj => {
      if (!obj.el) return;
      if (obj.chk && obj.chk.checked) obj.el.classList.remove('needs-attention');
      else if (!obj.el.value.trim()) obj.el.classList.add('needs-attention');
      else obj.el.classList.remove('needs-attention');
    });

    // ✨ PHASE 2: Evaluate Date and Trigger Warning Badge
    let expField = document.getElementById('expInput');
    let expBadge = document.getElementById('expDateWarningBadge');
    let chkNaExp = document.getElementById('chkNaExp');
    
    if (expField && expBadge) {
        let expVal = expField.value.trim();
        if (!expVal || (chkNaExp && chkNaExp.checked) || expVal.toUpperCase() === 'N/A' || expVal.toUpperCase() === 'NO_EXP') {
            expBadge.style.display = 'none';
        } else {
            let d = new Date(expVal);
            if (!isNaN(d.getTime())) {
                let today = new Date();
                let monthsDiff = (d.getFullYear() - today.getFullYear()) * 12 + (d.getMonth() - today.getMonth());
                
                if (d < today) {
                    expBadge.textContent = '🚨 EXPIRED';
                    expBadge.style.cssText = 'display:inline-block; padding:3px 8px; border-radius:4px; font-size:0.75rem; font-weight:bold; white-space:nowrap; margin-left:12px; background:#ffebee; color:#c62828; border:1px solid #c62828;';
                } else if (monthsDiff <= 12) {
                    expBadge.textContent = `⚠️ SHORT DATED (<${monthsDiff <= 6 ? '6' : '12'}m)`;
                    expBadge.style.cssText = 'display:inline-block; padding:3px 8px; border-radius:4px; font-size:0.75rem; font-weight:bold; white-space:nowrap; margin-left:12px; background:#fff3e0; color:#e65100; border:1px solid #e65100;';
                } else {
                    expBadge.textContent = '✓ GOOD DATE';
                    expBadge.style.cssText = 'display:inline-block; padding:3px 8px; border-radius:4px; font-size:0.75rem; font-weight:bold; white-space:nowrap; margin-left:12px; background:#e8f5e9; color:#2e7d32; border:1px solid #2e7d32;';
                }
            } else {
                expBadge.style.display = 'none';
            }
        }
    }

    this.updateCameraOverlayStatus();
  },

  openReportsHub() {
    this.lockCheatCodes(); 
    document.getElementById('screenSetup').style.display = 'none';
    document.getElementById('screenReports').style.display = 'block';

    // Reveal Internal Cost Valuation button exclusively for ADMIN and SYS_ADMIN
    let isAdmin = (typeof AuthManager !== 'undefined' && AuthManager.currentUser && (AuthManager.currentUser.isAdmin || AuthManager.currentUser.role === 'ADMIN' || AuthManager.currentUser.role === 'SYS_ADMIN'));
    let btnCost = document.getElementById('btnAdminCostReport');
    if (btnCost) btnCost.style.display = isAdmin ? 'block' : 'none';
    
    if (typeof UIManager.populateCustomerDropdown === 'function') UIManager.populateCustomerDropdown();
    if (typeof AuditManager.loadCloudSessionsForExport === 'function') AuditManager.loadCloudSessionsForExport();
    
    if (typeof ReportsManager !== 'undefined') {
        if (typeof ReportsManager.loadSubscribers === 'function') ReportsManager.loadSubscribers();
        if (typeof ReportsManager.refreshCustomListsUI === 'function') ReportsManager.refreshCustomListsUI();
    }
    if (typeof lucide !== 'undefined') lucide.createIcons();
  },

  closeReportsHub() {
    document.getElementById('screenReports').style.display = 'none';
    document.getElementById('screenSetup').style.display = 'block';
  },

  openDbEditor() {
    this.lockCheatCodes(); // ✨ Added
    document.getElementById('screenSetup').style.display = 'none';
    document.getElementById('screenDbEditor').style.display = 'block';
    DatabaseManager.renderDbGridEditor();
  },

  closeDbEditor() {
    document.getElementById('screenDbEditor').style.display = 'none';
    document.getElementById('screenSetup').style.display = 'block';
  },

  updateCameraOverlayStatus() {
    const hasGtin = document.getElementById('gtinInput').value.trim() !== '' || document.getElementById('chkNaGtin').checked;
    const hasLot = document.getElementById('lotInput').value.trim() !== '' || document.getElementById('chkNaLot').checked;
    const hasExp = document.getElementById('expInput').value.trim() !== '' || document.getElementById('chkNaExp').checked;
    if (document.getElementById('tagGtin')) document.getElementById('tagGtin').classList.toggle('captured', hasGtin);
    if (document.getElementById('tagLot')) document.getElementById('tagLot').classList.toggle('captured', hasLot);
    if (document.getElementById('tagExp')) document.getElementById('tagExp').classList.toggle('captured', hasExp);
  },

  setItemAction(act) {
    SessionManager.currentItemAction = act;
    if (document.getElementById('actBtnInv')) document.getElementById('actBtnInv').className = 'action-btn' + (act === 'Inventory' ? ' selected-inv' : '');
    if (document.getElementById('actBtnRes')) document.getElementById('actBtnRes').className = 'action-btn' + (act === 'Reserved' ? ' selected-res' : '');
    let tagRow = document.getElementById('rowCustomerTag');
    
    // ✨ FIX: Allow the tag row to appear during Stocktakes so reservations can be logged
    let wType = SessionManager.currentWorkflowType.toUpperCase();
    if (tagRow && (wType.includes('RECEIVING') || wType.includes('STOCKTAKE'))) {
        tagRow.style.display = (act === 'Reserved') ? 'flex' : 'none';
    }
  },

  openAuditHub() {
    this.lockCheatCodes(); // ✨ Added
    document.getElementById('screenSetup').style.display = 'none';
    document.getElementById('screenAuditHub').style.display = 'block';
  },

  closeAuditHub() {
    let trackModal = document.getElementById('shipmentTrackingModal');
    if (trackModal) trackModal.style.display = 'none'; // ✨ Force tracking modal closed

    document.getElementById('screenAuditHub').style.display = 'none';
    document.getElementById('screenSetup').style.display = 'block';
  },

  async triggerShareOrDownload(content, filename, mimeType) {
    try {
      // Create a Blob and generate an object URL
      let blob = new Blob([content], { type: mimeType });
      let a = document.createElement('a');
      let url = window.URL.createObjectURL(blob);
      
      // Assign download attributes and trigger silently
      a.style.display = 'none';
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      
      // Clean up DOM and memory
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (e) {
      alert("Export failed: " + e.message);
    }
  },

  openQboModal() {
    document.getElementById('qboModal').style.display = 'flex';
  },

  evaluateSyncIndicator() {
    let indicator = document.getElementById('syncIndicator');
    if (!indicator) return;

    // Check if we have un-synced completed sessions
    let archive = JSON.parse(localStorage.getItem('asp_session_archive')) || [];
    let unpushedCompleted = archive.filter(s => s.status === 'Completed' && !s.isSynced).length > 0;
    
    // Check if we have un-pushed database changes
    let pendingNew = JSON.parse(localStorage.getItem('asp_pending_new_items')) || [];
    let pendingUpd = JSON.parse(localStorage.getItem('asp_pending_updates')) || [];

    if (unpushedCompleted || pendingNew.length > 0 || pendingUpd.length > 0) {
      indicator.style.display = 'inline-block';
    } else {
      indicator.style.display = 'none';
    }
  },

  showCustomAlert(title, message, isError = false) {
    let modal = document.createElement('div');
    modal.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.85); z-index:999999; display:flex; justify-content:center; align-items:center; padding:15px; box-sizing:border-box;';
    let color = isError ? '#c62828' : '#0277bd';
    modal.innerHTML = `
      <div style="background:var(--card-bg, #fff); border-radius:8px; width:100%; max-width:400px; padding:20px; text-align:center; box-shadow:0 4px 20px rgba(0,0,0,0.5);">
        <h3 style="color:${color}; margin-top:0;">${title}</h3>
        <p style="color:var(--text-main, #555); font-size:0.95rem; margin-bottom:20px;">${message}</p>
        <button onclick="this.parentElement.parentElement.remove(); if (document.getElementById('screenScanning') && document.getElementById('screenScanning').style.display !== 'none') { setTimeout(() => { let el = document.getElementById('rawScan1'); if(el) el.focus(); }, 100); }" style="background:${color}; color:#fff; border:none; padding:10px 20px; border-radius:4px; font-weight:bold; cursor:pointer; width:100%;">OK</button>
      </div>`;
    document.body.appendChild(modal);
  },

  showCustomConfirm(title, message, onConfirmCallback) {
    let modal = document.createElement('div');
    modal.style.cssText = 'position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.85); z-index:999999; display:flex; justify-content:center; align-items:center; padding:15px; box-sizing:border-box;';
    modal.innerHTML = `
      <div style="background:var(--card-bg, #fff); border-radius:8px; width:100%; max-width:400px; padding:20px; text-align:center; box-shadow:0 4px 20px rgba(0,0,0,0.5);">
        <h3 style="color:#0277bd; margin-top:0;">${title}</h3>
        <p style="color:var(--text-main, #555); font-size:0.95rem; margin-bottom:20px;">${message}</p>
        <div style="display:flex; justify-content:space-between; gap:10px;">
          <button onclick="this.parentElement.parentElement.parentElement.remove()" style="flex:1; background:#757575; color:#fff; border:none; padding:10px; border-radius:4px; cursor:pointer;">Cancel</button>
          <button id="btnConfirmAction" style="flex:1; background:#0277bd; color:#fff; border:none; padding:10px; border-radius:4px; font-weight:bold; cursor:pointer;">Confirm</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    document.getElementById('btnConfirmAction').onclick = () => { modal.remove(); onConfirmCallback(); };
  },

  async checkForCloudUpdates() {
    let indicator = document.getElementById('syncIndicator');
    if (!indicator) return;

    try {
      let localLastSync = parseInt(localStorage.getItem('asp_last_cloud_sync') || '0', 10);
      let res = await fetch(`${ApiManager.cloudArchiveUrl}?action=CHECK_VERSION`);
      let data = await res.json();

      if (data && data.lastUpdated && data.lastUpdated > localLastSync) {
        
        let pendingNew = JSON.parse(localStorage.getItem('asp_pending_new_items')) || [];
        let pendingUpd = JSON.parse(localStorage.getItem('asp_pending_updates')) || [];
        
        // SAFETY GATE: Only sync if sitting idle, no pending data, AND user is logged in
        let isSafeToSync = !SessionManager.isSessionActive && pendingNew.length === 0 && pendingUpd.length === 0 && (typeof AuthManager !== 'undefined' && AuthManager.currentUser !== null);

        if (isSafeToSync && typeof window.masterSystemSync === 'function') {
            // SAFE! Run the full master sync automatically.
            window.masterSystemSync(null);
            indicator.style.display = 'none'; // Hide badge once synced
        } else {
            // UNSAFE! The user is working. Show the banner so they can sync later.
            indicator.innerHTML = '<i data-lucide="circle-alert" style="width:14px; height:14px; vertical-align:text-bottom;"></i> Cloud Updates Available';
            indicator.style.display = 'inline-block';
            if (typeof lucide !== 'undefined') lucide.createIcons();
        }
      }
    } catch (err) {
      console.warn("Could not check cloud version:", err);
    }
  },

  async openHelpScreen() {
    this.lockCheatCodes(); // ✨ Added
    document.getElementById('screenSettings').style.display = 'none';
    document.getElementById('screenHelp').style.display = 'block';

    const container = document.getElementById('helpContentContainer');
    try {
      let res = await fetch('Help.md');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      let mdText = await res.text();
      
      if (typeof showdown !== 'undefined') {
        let converter = new showdown.Converter({ tables: true, strikethrough: true, tasklists: true });
        container.innerHTML = converter.makeHtml(mdText);
      } else {
        // Fallback if CDN is offline
        container.innerHTML = `<pre style="white-space:pre-wrap; font-family:inherit;">${mdText}</pre>`;
      }
    } catch (err) {
      container.innerHTML = `<div style="color:#c62828; padding:10px;">Failed to load Help.md: ${err.message}</div>`;
    }
  },

  closeHelpScreen() {
    document.getElementById('screenHelp').style.display = 'none';
    document.getElementById('screenSettings').style.display = 'block';
  },

  hideAllConfirmButtons() {
    if (document.getElementById('btnConfirmGtin')) document.getElementById('btnConfirmGtin').style.display = 'none';
    if (document.getElementById('btnConfirmMfr')) document.getElementById('btnConfirmMfr').style.display = 'none';
    if (document.getElementById('gtinDiffBanner')) document.getElementById('gtinDiffBanner').style.display = 'none';
    if (document.getElementById('btnConfirmShelf')) document.getElementById('btnConfirmShelf').style.display = 'none'; // ✨ NEW
  },

  // ==========================================
  // CHEAT CODE ENGINE
  // ==========================================
  processCheatCode(inputEl) {
    let code = inputEl.value.toUpperCase().trim();
    
    if (typeof devToolsCheatCode !== 'undefined' && code === devToolsCheatCode.toUpperCase()) {
        inputEl.style.display = 'none';
        let devBtn = document.getElementById('btnDevTools');
        if (devBtn) devBtn.style.display = 'block';
        let feedWrap = document.getElementById('devFeedWrapper');
        if (feedWrap) feedWrap.style.display = 'block';
        inputEl.value = ''; 
    } 
  },

  lockCheatCodes() {
    let cheatInput = document.getElementById('cheatCodeInput');
    let devBtn = document.getElementById('btnDevTools');
    let feedWrap = document.getElementById('devFeedWrapper'); // ✨ NEW
    
    if (cheatInput && devBtn) {
        cheatInput.style.display = 'block';
        cheatInput.value = '';
        devBtn.style.display = 'none';
        if (feedWrap) feedWrap.style.display = 'none'; // ✨ NEW
    }
  },

  openDevTools() {
    this.lockCheatCodes();
    document.getElementById('screenSetup').style.display = 'none';
    document.getElementById('screenDevTools').style.display = 'block';
    this.switchDevToolsView('home');
    
    // Load available sessions into the reversal dropdown
    if (typeof SessionManager !== 'undefined' && typeof SessionManager.loadReversibleSessions === 'function') {
      SessionManager.loadReversibleSessions();
    }
    if (typeof lucide !== 'undefined') lucide.createIcons();
  },

  switchDevToolsView(viewName) {
    let home = document.getElementById('devViewHome');
    let diag = document.getElementById('devViewDiagnostics');
    let maint = document.getElementById('devViewMaintenance');

    if (home) home.style.display = (viewName === 'home') ? 'block' : 'none';
    if (diag) diag.style.display = (viewName === 'diagnostics') ? 'block' : 'none';
    if (maint) maint.style.display = (viewName === 'maintenance') ? 'block' : 'none';

    if (viewName === 'maintenance' && typeof SessionManager !== 'undefined' && typeof SessionManager.loadReversibleSessions === 'function') {
      SessionManager.loadReversibleSessions();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (typeof lucide !== 'undefined') lucide.createIcons();
  },

  closeDevTools() {
    document.getElementById('screenDevTools').style.display = 'none';
    document.getElementById('screenSetup').style.display = 'block';
  },

  sendBugReport() {
    document.getElementById('bugDescInput').value = ''; // Reset on open
    document.getElementById('bugReportModal').style.display = 'flex';
  },

  async submitBugPayload() {
    let desc = document.getElementById('bugDescInput').value.trim();
    if (!desc) {
      alert("Please provide a description of the issue.");
      return;
    }

    // Grab the category and format it into the description payload
    let category = document.getElementById('bugCategorySelect').value;
    let formattedDesc = `[${category}]\n${desc}`;
    
    let btn = document.getElementById('btnSubmitBug');
    if (btn) { btn.textContent = "Sending..."; btn.disabled = true; }
    
    let userName = (typeof AuthManager !== 'undefined' && AuthManager.currentUser) ? AuthManager.currentUser.name : "Unknown Operator";
    let isSandbox = document.getElementById('chkSandboxMode') ? document.getElementById('chkSandboxMode').checked : false;
    
    let versionText = "Unknown";
    let versionEl = document.getElementById('appVersionDisplay');
    if (versionEl) {
      versionText = versionEl.textContent.replace('App Version:', '').trim();
    }
    
    let payload = {
      action: "REPORT_BUG",
      payload: {
        userName: userName,
        appVersion: versionText,
        sessionName: (typeof SessionManager !== 'undefined') ? SessionManager.currentSessionName : "None",
        workflowType: (typeof SessionManager !== 'undefined') ? SessionManager.currentWorkflowType : "None",
        description: formattedDesc,
        environment: ENV_CONFIG.ENVIRONMENT_NAME || (isSandbox ? "Sandbox" : "Production")
      }
    };

    try {
      let activeUrl = (typeof ApiManager !== 'undefined') ? ApiManager.cloudArchiveUrl : ENV_CONFIG.CLOUD_ARCHIVE_URL;
      
      await fetch(activeUrl, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      });
      
      // ✨ FIX: Hide the modal instead of destroying it
      document.getElementById('bugReportModal').style.display = 'none';
      this.showCustomAlert("Report Sent", "✅ Thank you! Your bug report and diagnostic data have been sent to IT Operations.");
    } catch (err) {
      alert("Failed to send bug report. Please check your internet connection.");
    } finally {
      if (btn) { btn.textContent = "Submit Report"; btn.disabled = false; }
    }
  },

  initDebugConsole() {
    if (this.debugConsoleInitialized) return;
    this.debugConsoleInitialized = true;
    
    // Create the floating console container dynamically
    const floatContainer = document.createElement('div');
    floatContainer.id = 'floatingDebugConsoleContainer';
    floatContainer.style.cssText = 'display:none; position:fixed; bottom:20px; right:20px; width:350px; height:280px; background:rgba(26, 29, 32, 0.95); border:2px solid #4caf50; border-radius:6px; z-index:999999; flex-direction:column; box-shadow:0 6px 20px rgba(0,0,0,0.6);';
    
    floatContainer.innerHTML = `
      <div style="background:#2e7d32; color:#fff; padding:8px 12px; font-weight:bold; font-size:0.9rem; display:flex; justify-content:space-between; align-items:center; border-top-left-radius:4px; border-top-right-radius:4px; cursor:move;" id="floatingDebugHeader">
        <span>🐞 Debug Console</span>
        <div>
          <button onclick="document.getElementById('customDebugOutput').innerHTML=''" style="background:none; border:none; color:#fff; cursor:pointer; margin-right:12px; font-size:1.1rem;" title="Clear Logs">🚫</button>
          <button onclick="UIManager.toggleDebugConsole()" style="background:none; border:none; color:#fff; cursor:pointer; font-size:1.1rem;" title="Hide Console">✖</button>
        </div>
      </div>
      <div id="customDebugOutput" style="flex:1; padding:10px; overflow-y:auto; color:#a5d6a7; font-family:monospace; font-size:0.8rem; display:flex; flex-direction:column; gap:4px;">
        <div style="color:#888;">> Console initialized... Waiting for events.</div>
      </div>
    `;
    document.body.appendChild(floatContainer);

    // Make the console draggable by its header
    const header = document.getElementById('floatingDebugHeader');
    let isDragging = false, currentX, currentY, initialX, initialY, xOffset = 0, yOffset = 0;
    
    header.addEventListener('mousedown', (e) => {
      initialX = e.clientX - xOffset; initialY = e.clientY - yOffset;
      if (e.target === header || e.target.parentNode === header) isDragging = true;
    }, false);
    
    document.addEventListener('mouseup', () => { initialX = currentX; initialY = currentY; isDragging = false; }, false);
    document.addEventListener('mousemove', (e) => {
      if (isDragging) {
        e.preventDefault();
        currentX = e.clientX - initialX; currentY = e.clientY - initialY;
        xOffset = currentX; yOffset = currentY;
        floatContainer.style.transform = `translate3d(${currentX}px, ${currentY}px, 0)`;
      }
    }, false);

    // Override native console to output to UI
    const originalLog = console.log;
    const originalWarn = console.warn;
    const originalError = console.error;
    
    const logToUI = (msg, color) => {
      const consoleEl = document.getElementById('customDebugOutput');
      if (!consoleEl) return;
      const div = document.createElement('div');
      div.style.color = color;
      div.style.borderBottom = '1px solid #444';
      div.style.padding = '4px 0';
      
      let text = typeof msg === 'object' ? JSON.stringify(msg) : String(msg);
      const timestamp = new Date().toLocaleTimeString([], {hour12:false});
      div.textContent = `[${timestamp}] ${text}`;
      consoleEl.appendChild(div);
      consoleEl.scrollTop = consoleEl.scrollHeight;
    };

    console.log = (...args) => { originalLog.apply(console, args); logToUI(args.join(' '), '#a5d6a7'); };
    console.warn = (...args) => { originalWarn.apply(console, args); logToUI(args.join(' '), '#ffcc80'); };
    console.error = (...args) => { originalError.apply(console, args); logToUI(args.join(' '), '#ef9a9a'); };
  },

  showShopifySyncingBadge(show, count = 0, currentBatch = 0, totalBatches = 0) {
      let badge = document.getElementById('floatingShopifyBadge');
      if (!badge && show) {
          badge = document.createElement('div');
          badge.id = 'floatingShopifyBadge';
          badge.style.cssText = 'position:fixed; top:20px; left:50%; transform:translateX(-50%); background:#f57f17; color:#fff; padding:12px 20px; border-radius:8px; font-weight:bold; font-size:0.9rem; box-shadow:0 4px 10px rgba(0,0,0,0.3); z-index:999999; display:flex; flex-direction:column; gap:8px; width: 300px; text-align:center;';
          document.body.appendChild(badge);
      }
      if (show && badge) {
          let pct = totalBatches > 0 ? Math.round((currentBatch / totalBatches) * 100) : 0;
          badge.innerHTML = `
            <div style="display:flex; align-items:center; justify-content:center; gap:8px;">
                <div style="width:16px; height:16px; border:3px solid #fff; border-top-color:transparent; border-radius:50%; animation:spin 1s linear infinite;"></div> 
                <span>Syncing ${count} updates to Shopify...please wait to close or refresh the browser.</span>
            </div>
            <div style="font-size:0.75rem; color:#ffe082;">Batch ${currentBatch} of ${totalBatches}</div>
            <div style="width:100%; background:rgba(255,255,255,0.3); border-radius:4px; height:6px; overflow:hidden; margin-top:2px;">
                <div style="width:${pct}%; background:#fff; height:100%; transition: width 0.5s ease;"></div>
            </div>
          `;
          badge.style.display = 'flex';
          if (!document.getElementById('spinKeyframes')) {
              let style = document.createElement('style'); style.id = 'spinKeyframes';
              style.innerHTML = `@keyframes spin { 100% { transform: rotate(360deg); } }`;
              document.head.appendChild(style);
          }
      } else if (!show && badge) {
          badge.innerHTML = `✅ Shopify Sync Complete`;
          badge.style.backgroundColor = '#2e7d32';
          setTimeout(() => badge.style.display = 'none', 3000);
      }
  },

  toggleDebugConsole() {
    let fc = document.getElementById('floatingDebugConsoleContainer');
    if (fc) {
      fc.style.display = fc.style.display === 'none' ? 'flex' : 'none';
    }
  },

  _activeRemoteReserve: null,

  openRemoteReserveModal(targetRef, displayRef, lot, exp, maxDisplayQty, uomMult, isBundle, shelf) {
    if (typeof AuthManager !== 'undefined' && AuthManager.isGuest) {
      alert("Guest users cannot reserve inventory.");
      return;
    }

    this._activeRemoteReserve = {
      targetRef: String(targetRef || '').toUpperCase().trim(),
      displayRef: String(displayRef || targetRef || '').toUpperCase().trim(),
      lot: String(lot || 'NO_LOT').trim(),
      exp: String(exp || 'NO_EXP').trim(),
      maxDisplayQty: parseInt(maxDisplayQty, 10) || 1,
      uomMult: parseInt(uomMult, 10) || 1,
      isBundle: !!isBundle,
      shelf: shelf || 'Unassigned'
    };

    let unitLabel = this._activeRemoteReserve.isBundle
      ? `Boxes (Box of ${this._activeRemoteReserve.uomMult})`
      : 'Units (Each)';

    let summaryEl = document.getElementById('remoteReserveItemSummary');
    if (summaryEl) {
      summaryEl.innerHTML = `
        <div><strong>REF:</strong> ${this._activeRemoteReserve.displayRef} &nbsp;|&nbsp; <strong>Shelf:</strong> ${this._activeRemoteReserve.shelf}</div>
        <div><strong>Lot:</strong> ${this._activeRemoteReserve.lot} &nbsp;|&nbsp; <strong>Exp:</strong> ${this._activeRemoteReserve.exp}</div>
        <div><strong>Max Unreserved Available:</strong> <span style="color:#2e7d32; font-weight:bold;">${this._activeRemoteReserve.maxDisplayQty} ${unitLabel}</span></div>
      `;
    }

    let custSelect = document.getElementById('remoteReserveCustomer');
    if (custSelect && typeof DatabaseManager !== 'undefined') {
      let validCusts = (DatabaseManager.customers || [])
        .filter(c => c && !c.startsWith('+') && c !== '#ERROR!')
        .sort((a, b) => a.localeCompare(b));
      custSelect.innerHTML = `<option value="">-- Select Customer --</option>` +
        validCusts.map(c => `<option value="${c}">${c}</option>`).join('') +
        `<option value="+ Add Customer">+ Add Customer</option>`;
      custSelect.onchange = function() {
        if (typeof DatabaseManager !== 'undefined' && typeof DatabaseManager.handleRemoteReserveCustomerSelect === 'function') {
          DatabaseManager.handleRemoteReserveCustomerSelect(this.value);
        }
      };
    }

    let orderEl = document.getElementById('remoteReserveOrder');
    if (orderEl) orderEl.value = '';

    let qtyLabel = document.getElementById('remoteReserveQtyLabel');
    if (qtyLabel) qtyLabel.textContent = `Quantity to Reserve (${unitLabel})`;

    let qtyEl = document.getElementById('remoteReserveQty');
    if (qtyEl) {
      qtyEl.max = this._activeRemoteReserve.maxDisplayQty;
      qtyEl.value = 1;
    }

    let modal = document.getElementById('remoteReserveModal');
    if (modal) modal.style.display = 'flex';
  },

  closeRemoteReserveModal() {
    this._activeRemoteReserve = null;
    let modal = document.getElementById('remoteReserveModal');
    if (modal) modal.style.display = 'none';
  },

  async submitRemoteReserve() {
    let ctx = this._activeRemoteReserve;
    if (!ctx) return;

    let customer = document.getElementById('remoteReserveCustomer') ? document.getElementById('remoteReserveCustomer').value.trim() : '';
    let rawOrder = document.getElementById('remoteReserveOrder') ? document.getElementById('remoteReserveOrder').value.trim() : '';
    let qty = parseInt(document.getElementById('remoteReserveQty') ? document.getElementById('remoteReserveQty').value : '0', 10) || 0;

    if (!customer || customer === '+ Add Customer') { alert("Please select a Customer Account."); return; }
    if (qty <= 0 || qty > ctx.maxDisplayQty) {
      alert(`Please enter a quantity between 1 and ${ctx.maxDisplayQty}.`);
      return;
    }

    let btn = document.getElementById('btnConfirmRemoteReserve');
    let origText = btn ? btn.innerHTML : '🚩 Confirm Remote Reserve';
    if (btn) { btn.innerHTML = '⏳ Reserving...'; btn.disabled = true; }

    try {
      let cleanOrder = rawOrder.replace(/^PO(?:#\s*|\s+|(?=\d))/i, '').trim();
      let totalEaches = qty * ctx.uomMult;
      let sessId = 'RR-' + Date.now();
      let now = new Date();
      let userName = (typeof AuthManager !== 'undefined' && AuthManager.currentUser) ? AuthManager.currentUser.name : 'Operator';

      let sessionObj = {
        id: sessId,
        status: "Completed",
        isSynced: true,
        userName: userName,
        sessionName: `${customer}${cleanOrder ? ' (' + cleanOrder + ')' : ''} [Remote Reserve]`,
        orderNum: cleanOrder,
        workflowType: "Reserving",
        dateStr: now.toLocaleDateString(),
        lastUpdated: now.toISOString(),
        scannedObjects: [{
          ref: ctx.targetRef,
          lot: (ctx.lot && ctx.lot !== 'N/A' && ctx.lot !== 'NO_LOT') ? ctx.lot : 'NO_LOT',
          exp: (ctx.exp && ctx.exp !== 'N/A' && ctx.exp !== 'NO_EXP') ? ctx.exp : 'NO_EXP',
          qty: totalEaches,
          actionTag: "Reserved",
          customerTag: customer,
          orderNum: cleanOrder,
          sessionId: sessId,
          pullStatus: "PENDING_PULL"
        }]
      };

      let activeUrl = (typeof ApiManager !== 'undefined') ? ApiManager.getActiveArchiveUrl() : SessionManager.getActiveArchiveUrl();
      let res = await fetch(activeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: "COMMIT_SESSION", payload: sessionObj })
      });
      let data = await res.json();
      if (data.status !== "success") throw new Error(data.message || "Cloud reservation failed.");

      // Update local catalog reserved count immediately and push Shopify update
      if (typeof DatabaseManager !== 'undefined' && Array.isArray(DatabaseManager.db)) {
        let pItem = DatabaseManager.db.find(i => DatabaseManager.getItemSku(i) === ctx.targetRef);
        if (pItem) {
          pItem.reservedQty = (parseInt(pItem.reservedQty, 10) || 0) + totalEaches;
          localStorage.setItem('asp_wh_db', JSON.stringify(DatabaseManager.db));
        }
        let shopifyPayload = DatabaseManager.buildShopifyPayload([ctx.targetRef]);
        if (shopifyPayload.length > 0) {
          fetch(activeUrl, {
            method: 'POST', mode: 'no-cors',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action: "SYNC_SHOPIFY", payload: shopifyPayload })
          }).catch(() => console.warn("Background Shopify reserve sync failed."));
        }
      }

      if (typeof SessionManager !== 'undefined' && typeof SessionManager.fetchAllocationsFromCloud === 'function') {
        await SessionManager.fetchAllocationsFromCloud();
        localStorage.setItem('asp_last_cloud_sync', Date.now().toString());
      }

      let reservedDesc = ctx.isBundle ? `${qty} box(es) (${totalEaches} units)` : `${totalEaches} unit(s)`;
      this.closeRemoteReserveModal();
      this.executeQuickLookup();

      this.showCustomAlert(
        "Remote Reserve Complete",
        `✅ Reserved <strong>${reservedDesc}</strong> of <strong>${ctx.displayRef}</strong> (Lot: ${ctx.lot}) for <strong>${customer}</strong>${cleanOrder ? ' — Order ' + cleanOrder : ''}.<br><br>📦 <strong>Warehouse Reminder:</strong> Stock is deducted from Shopify and queued under <em>Pending Warehouse Bin Pulls</em> until the physical box is moved to the customer's reserved bin.`
      );
    } catch (err) {
      alert("Remote Reserve Error: " + err.message);
    } finally {
      if (btn) { btn.innerHTML = origText; btn.disabled = false; }
    }
  },

  renderPendingBinPulls() {
    let hub = document.getElementById('pendingBinPullsHub');
    let listEl = document.getElementById('pendingBinPullsList');
    let countEl = document.getElementById('pendingBinPullsCount');
    if (!hub || !listEl) return;

    if (typeof AuthManager !== 'undefined' && AuthManager.isGuest) {
      hub.style.display = 'none';
      return;
    }

    let allocations = JSON.parse(localStorage.getItem('asp_allocations') || '{}');
    let groupedByCustomer = {};
    let totalPendingCount = 0;

    Object.keys(allocations).sort().forEach(cust => {
      if (cust.toUpperCase() === 'ASP DAMAGED INVENTORY') return;
      let custItems = allocations[cust] || {};
      Object.keys(custItems).sort().forEach(ref => {
        let bucket = custItems[ref];
        if (!bucket || !Array.isArray(bucket.details)) return;
        bucket.details.forEach(det => {
          if (String(det.pullStatus || '').toUpperCase().trim() === 'PENDING_PULL' && (parseInt(det.qty, 10) || 0) > 0) {
            let dbItem = (typeof DatabaseManager !== 'undefined' && Array.isArray(DatabaseManager.db))
              ? DatabaseManager.db.find(i => DatabaseManager.getItemSku(i) === String(ref).toUpperCase().trim())
              : null;
            if (!groupedByCustomer[cust]) groupedByCustomer[cust] = { totalQty: 0, items: [] };
            let q = parseInt(det.qty, 10) || 0;
            groupedByCustomer[cust].totalQty += q;
            groupedByCustomer[cust].items.push({
              cust: cust,
              ref: ref,
              orderNum: det.orderNum || '',
              lot: det.lot || 'NO_LOT',
              exp: det.exp || 'NO_EXP',
              qty: q,
              sessionId: det.sessionId || '',
              shelf: (dbItem && dbItem.shelf) ? dbItem.shelf : 'Unassigned'
            });
            totalPendingCount++;
          }
        });
      });
    });

    let customerKeys = Object.keys(groupedByCustomer).sort();
    if (customerKeys.length === 0) {
      hub.style.display = 'none';
      listEl.innerHTML = '';
      if (countEl) countEl.textContent = '0';
      return;
    }

    hub.style.display = 'block';
    if (countEl) countEl.textContent = `${totalPendingCount} (${customerKeys.length} Cust)`;

    let isSalesOnly = (typeof AuthManager !== 'undefined' && AuthManager.currentUser && AuthManager.currentUser.role === 'SALES');
    const esc = (v) => String(v || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");

    listEl.innerHTML = customerKeys.map(cust => {
      let group = groupedByCustomer[cust];
      let itemRowsHtml = group.items.map(item => `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 4px; border-top:1px dashed var(--border-color, #e0e0e0); flex-wrap:wrap;">
          <div style="font-size:0.82rem; line-height:1.35;">
            <div>
              <strong style="color:var(--heading-color, #00796b);">${item.ref}</strong>  | 
              <strong>Qty:</strong> ${item.qty}  | 
              <strong>Shelf:</strong> <span style="color:#0277bd; font-weight:700;">${item.shelf}</span>
              ${item.orderNum ? `<span style="color:#555; font-weight:600;"> · Order: ${item.orderNum}</span>` : ''}
            </div>
            <div style="font-size:0.75rem; color:#666;">Lot: ${item.lot}  |  Exp: ${item.exp}</div>
          </div>
          ${isSalesOnly
            ? `<span class="badge-info" style="background:#fff3e0; color:#e65100; border:1px solid #ffcc80; font-size:0.72rem; padding:3px 7px;">⏳ Pending Pull</span>`
            : `<button class="btn-saas-primary" style="width:auto; margin-top:0; padding:5px 10px; font-size:0.75rem; background:#2e7d32; white-space:nowrap;" onclick="UIManager.confirmBinPull('${esc(item.cust)}', '${esc(item.ref)}', '${esc(item.lot)}', '${esc(item.exp)}', '${esc(item.orderNum)}', '${esc(item.sessionId)}', ${item.qty}, this)">✅ Pulled</button>`
          }
        </div>
      `).join('');

      let pullAllBtn = (!isSalesOnly && group.items.length > 1)
        ? `<button class="btn-saas-primary" style="width:auto; margin-top:0; padding:4px 10px; font-size:0.74rem; background:#1b5e20; white-space:nowrap;" onclick="event.preventDefault(); event.stopPropagation(); UIManager.confirmAllCustomerBinPulls('${esc(cust)}', this)">✅ Pull All (${group.items.length})</button>`
        : '';

      return `
        <details open style="background:var(--card-bg, #fff); border:1px solid #ffcc80; border-radius:6px; padding:8px 10px;">
          <summary style="cursor:pointer; display:flex; justify-content:space-between; align-items:center; gap:8px; list-style:none; font-weight:700;">
            <span style="color:#0277bd; font-size:0.88rem;">📂 ${cust} <span style="font-weight:600; color:#e65100; font-size:0.78rem;">(${group.items.length} item${group.items.length > 1 ? 's' : ''} · ${group.totalQty} units)</span></span>
            ${pullAllBtn}
          </summary>
          <div style="margin-top:6px;">
            ${itemRowsHtml}
          </div>
        </details>
      `;
    }).join('');
  },

  async confirmAllCustomerBinPulls(cust, btnEl) {
    let origText = btnEl ? btnEl.innerHTML : '✅ Pull All';
    if (btnEl) { btnEl.innerHTML = '⏳ Updating...'; btnEl.disabled = true; }

    try {
      let userName = (typeof AuthManager !== 'undefined' && AuthManager.currentUser) ? AuthManager.currentUser.name : 'Warehouse Operator';
      let activeUrl = (typeof ApiManager !== 'undefined') ? ApiManager.getActiveArchiveUrl() : SessionManager.getActiveArchiveUrl();

      let res = await fetch(activeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: "MARK_ALLOCATION_PULLED",
          payload: {
            customerName: cust,
            pullAllForCustomer: true,
            userName: userName
          }
        })
      });
      let data = await res.json();
      if (data.status !== "success") throw new Error(data.message || "Could not confirm bin pulls.");

      if (typeof SessionManager !== 'undefined' && typeof SessionManager.fetchAllocationsFromCloud === 'function') {
        await SessionManager.fetchAllocationsFromCloud();
      } else {
        this.renderPendingBinPulls();
      }

      let binModal = document.getElementById('binViewerModal');
      if (binModal && binModal.style.display === 'flex') {
        this.openBinViewerModal();
      }
    } catch (err) {
      alert("Bin Pull Update Failed: " + err.message);
      if (btnEl) { btnEl.innerHTML = origText; btnEl.disabled = false; }
    }
  },

  async confirmBinPull(cust, ref, lot, exp, orderNum, sessionId, qty, btnEl) {
    let origText = btnEl ? btnEl.innerHTML : '✅ Pulled';
    if (btnEl) { btnEl.innerHTML = '⏳ Updating...'; btnEl.disabled = true; }

    try {
      let userName = (typeof AuthManager !== 'undefined' && AuthManager.currentUser) ? AuthManager.currentUser.name : 'Warehouse Operator';
      let activeUrl = (typeof ApiManager !== 'undefined') ? ApiManager.getActiveArchiveUrl() : SessionManager.getActiveArchiveUrl();

      let res = await fetch(activeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: "MARK_ALLOCATION_PULLED",
          payload: {
            customerName: cust,
            ref: ref,
            lot: (lot === 'NO_LOT') ? '' : lot,
            exp: (exp === 'NO_EXP') ? '' : exp,
            orderNum: orderNum,
            sessionId: sessionId,
            qty: qty,
            userName: userName
          }
        })
      });
      let data = await res.json();
      if (data.status !== "success") throw new Error(data.message || "Could not confirm bin pull.");

      if (typeof SessionManager !== 'undefined' && typeof SessionManager.fetchAllocationsFromCloud === 'function') {
        await SessionManager.fetchAllocationsFromCloud();
      } else {
        this.renderPendingBinPulls();
      }

      let binModal = document.getElementById('binViewerModal');
      if (binModal && binModal.style.display === 'flex') {
        this.openBinViewerModal();
      }
    } catch (err) {
      alert("Bin Pull Update Failed: " + err.message);
      if (btnEl) { btnEl.innerHTML = origText; btnEl.disabled = false; }
    }
  }
};
/* =======================================================================
 * Allied Surgical Products - Inventory Management System
 * File: js/uiManager.js
 * Author: Thomas Seyfors
 * Date Created: August 2026
 * 
 * Description:
 *   User interface interaction manager handling theme toggling, dynamic font 
 *   scaling, field validation highlighting, dynamic modals, and native 
 *   file download triggers.
 *
 * Affected Features:
 *   - Customer Bin & Damaged Bin Viewers
 *   - Quick Item Lookup Modal
 *   - Alert & Confirmation Modals
 *   - Sandbox Environment Toggles
 *   - Live Debug Console Floating UI
 *   - Native Blob / PDF File Downloader
 *
 * Copyright (c) 2026 Thomas Seyfors / Allied Surgical Products.
 * All Rights Reserved.
 * ======================================================================= */
