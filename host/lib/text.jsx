// text.jsx - find/replace text, lorem ipsum, typewriter, number counter, text box
(function () {
    var T = MMW.tools;

    function textLayers(c, allIfNone) {
        var out = [], i;
        for (i = 1; i <= c.numLayers; i++) {
            var L = c.layer(i);
            if (L instanceof TextLayer && (L.selected || (allIfNone && !c.selectedLayers.length))) out.push(L);
        }
        if (!out.length) MMW.fail("Select text layers.");
        return out;
    }
    function srcText(L) { return L.property("ADBE Text Properties").property("ADBE Text Document"); }
    function ensureEffect(L, matchName, name, val) {
        var fx = L.property("ADBE Effect Parade"), ex = fx.property(name);
        if (ex) return ex;
        var e = MMW.addEffect(L, matchName, name);
        if (val !== undefined) e.property(1).setValue(val);
        return L.property("ADBE Effect Parade").property(name);
    }

    // o.find, o.replace - in the selected text layers (or all text layers if none selected).
    T.findReplaceText = function (o) {
        if (!o.find) MMW.fail("Enter the text to find.");
        var c = MMW.comp(), list = textLayers(c, true), n = 0;
        for (var i = 0; i < list.length; i++) {
            var p = srcText(list[i]);
            if (p.numKeys > 0) {
                for (var k = 1; k <= p.numKeys; k++) {
                    var dk = p.keyValue(k);
                    if (dk.text.indexOf(o.find) >= 0) { dk.text = dk.text.split(o.find).join(o.replace || ""); p.setValueAtKey(k, dk); n++; }
                }
            } else {
                var d = p.value;
                if (d.text.indexOf(o.find) >= 0) { d.text = d.text.split(o.find).join(o.replace || ""); p.setValue(d); n++; }
            }
        }
        return "Replaced in " + n + " place(s).";
    };

    var LOREM = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat";
    // o.words: word count
    T.loremIpsum = function (o) {
        var c = MMW.comp(), words = LOREM.split(" "), n = Math.max(1, parseInt(o.words, 10) || 12), out = [];
        for (var i = 0; i < n; i++) out.push(words[i % words.length]);
        var txt = out.join(" ");
        txt = txt.charAt(0).toUpperCase() + txt.slice(1) + ".";
        var L = c.layers.addBoxText([Math.round(c.width * 0.6), Math.round(c.height * 0.4)], txt);
        L.name = "Lorem Ipsum";
        return "Created a " + n + "-word text.";
    };

    // Typewriter: reveals characters via the "Typewriter %" slider (keys 0 -> 100 over o.seconds).
    T.typewriter = function (o) {
        var c = MMW.comp(), list = textLayers(c), dur = Number(o.seconds) || 2;
        for (var i = 0; i < list.length; i++) {
            var L = list[i];
            var s = ensureEffect(L, "ADBE Slider Control", "Typewriter %").property(1);
            var cur = ensureEffect(L, "ADBE Checkbox Control", "Cursor").property(1);
            if (s.numKeys === 0) { s.setValueAtTime(L.inPoint, 0); s.setValueAtTime(L.inPoint + dur, 100); }
            if (o.cursor) cur.setValue(1);
            srcText(L).expression =
                "var p=clamp(effect(\"Typewriter %\")(1),0,100)/100, s=value.toString();\n" +
                "var n=Math.round(s.length*p), out=s.substr(0,n);\n" +
                "if(effect(\"Cursor\")(1)==1 && (p<1 || Math.floor(time*2)%2==0)) out+=\"|\";\nout;";
        }
        return "Typewriter -> " + list.length + " text layer.";
    };

    // Number Counter: a new text layer (or the selected text) driven by the "Counter" slider.
    T.numberCounter = function (o) {
        var c = MMW.comp(), list = [], i;
        var sel = c.selectedLayers;
        for (i = 0; i < sel.length; i++) if (sel[i] instanceof TextLayer) list.push(sel[i]);
        if (!list.length) {
            var L0 = c.layers.addText("0");
            L0.name = "Number Counter";
            list.push(L0);
        }
        var dec = Math.max(0, Math.min(6, parseInt(o.decimals, 10) || 0)), from = Number(o.from) || 0, to = (o.to === undefined || o.to === "") ? 100 : Number(o.to);
        for (i = 0; i < list.length; i++) {
            var L = list[i];
            var s = ensureEffect(L, "ADBE Slider Control", "Counter").property(1);
            if (s.numKeys === 0) { s.setValueAtTime(L.inPoint, from); s.setValueAtTime(L.inPoint + (Number(o.seconds) || 2), to); }
            srcText(L).expression =
                "var v=effect(\"Counter\")(1), d=" + dec + ", sep=" + (o.separator ? "true" : "false") + ";\n" +
                "var s=Math.abs(v).toFixed(d), parts=s.split(\".\");\n" +
                "if(sep) parts[0]=parts[0].replace(/\\B(?=(\\d{3})+(?!\\d))/g, \",\");\n" +
                MMW.quote(o.prefix || "") + " + (v<0?\"-\":\"\") + parts.join(\".\") + " + MMW.quote(o.suffix || "") + ";";
        }
        return "Number counter -> " + list.length + " layer.";
    };

    // Text Box: a background shape layer that resizes with the text.
    // The box is parented to its text: Ctrl+D on both gives a new pair whose box is parented to the new
    // text, and the box reads its size from its parent - so editing text 2 resizes box 2. Without a text
    // parent it falls back to the text layer right above it, then to the text's name.
    // Everything is set from the box's Effect Controls:
    //   Shape Type (Rectangle / Pill), Lock Size + Sample Time, Roundness,
    //   Fill (on, color, opacity), Stroke (on, color, width, distance, opacity, dash, gap),
    //   Margin Left / Right / Top / Bottom, Uniform Scale, Scale X / Y, Anchor X / Y, Offset X / Y (% of the box), Skew.
    var V = "ADBE Vectors Group", RV = "ADBE Root Vectors Group", TG = "ADBE Vector Transform Group";
    function boxExpr(textName) {
        return "var t = null;\n" +
            "try { if (hasParent) { parent.text.sourceText; t = parent; } } catch (e0) { t = null; }\n" +
            "if (!t) { try { t = thisComp.layer(index - 1); t.text.sourceText; } catch (e1) { t = thisComp.layer(" + MMW.quote(textName) + "); } }\n" +
            "var child = hasParent && parent.index == t.index;  // parented: the box already scales with the text\n" +
            "var tm = effect(\"Lock Size\")(1) == 1 ? effect(\"Sample Time\")(1) : time;\n" +
            "var r = t.sourceRectAtTime(tm, false), s = child ? [1, 1] : [t.transform.scale[0] / 100, t.transform.scale[1] / 100];  // no array math: JavaScript engine\n" +
            "var mL = effect(\"Margin Left\")(1), mR = effect(\"Margin Right\")(1), mT = effect(\"Margin Top\")(1), mB = effect(\"Margin Bottom\")(1);\n" +
            "var w = Math.max(0, r.width * s[0] + mL + mR), h = Math.max(0, r.height * s[1] + mT + mB);\n" +
            "var c0 = fromComp(t.toComp([r.left + r.width / 2, r.top + r.height / 2]));\n" +
            "var c = [c0[0] + (mR - mL) / 2, c0[1] + (mB - mT) / 2];\n";
    }
    function fxAdd(L, mn, name, val) {
        var P = L.property("ADBE Effect Parade"), e = P.property(name);
        if (!e) { e = MMW.addEffect(L, mn, name); if (val !== undefined) try { e.property(1).setValue(val); } catch (x) {} }
        return e;
    }
    function fxMenu(L, name, items, idx) {  // Dropdown Menu Control: renamed after setPropertyParameters
        var P = L.property("ADBE Effect Parade");
        if (P.property(name)) return;
        var e = P.addProperty("ADBE Dropdown Control"), at = e.propertyIndex;
        try { e.property(1).setPropertyParameters(items); } catch (x) {}
        e = L.property("ADBE Effect Parade").property(at);
        e.name = name;
        try { e.property(1).setValue(idx); } catch (x2) {}
    }
    function boxControls(L, o) {
        var P = L.property("ADBE Effect Parade"), old = function (n, d) { var e = P.property(n); return e ? e.property(1).value : d; };
        var px = old("Padding X", Number(o.padX) || 24), py = old("Padding Y", Number(o.padY) || 14);
        var fillCol = o.color || [0.1, 0.1, 0.12];
        try { fillCol = L.property(RV).property(1).property(V).property("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").value; } catch (x) {}
        fxMenu(L, "Shape Type", ["Rectangle", "Pill"], 1);
        fxAdd(L, "ADBE Checkbox Control", "Lock Size", 0);
        fxAdd(L, "ADBE Slider Control", "Sample Time", 0);
        fxAdd(L, "ADBE Slider Control", "Roundness", Number(o.round) || 8);
        fxAdd(L, "ADBE Checkbox Control", "Enable Fill", 1);
        fxAdd(L, "ADBE Color Control", "Fill Color", fillCol);
        fxAdd(L, "ADBE Slider Control", "Fill Opacity", 100);
        fxAdd(L, "ADBE Checkbox Control", "Enable Stroke", 0);
        fxAdd(L, "ADBE Color Control", "Stroke Color", [1, 1, 1]);
        fxAdd(L, "ADBE Slider Control", "Stroke Width", 2);
        fxAdd(L, "ADBE Slider Control", "Stroke Distance", 0);
        fxAdd(L, "ADBE Slider Control", "Stroke Opacity", 100);
        fxAdd(L, "ADBE Slider Control", "Dash", 0);
        fxAdd(L, "ADBE Slider Control", "Gap", 6);
        fxAdd(L, "ADBE Slider Control", "Margin Left", px);
        fxAdd(L, "ADBE Slider Control", "Margin Right", px);
        fxAdd(L, "ADBE Slider Control", "Margin Top", py);
        fxAdd(L, "ADBE Slider Control", "Margin Bottom", py);
        fxAdd(L, "ADBE Slider Control", "Uniform Scale %", 100);
        fxAdd(L, "ADBE Slider Control", "Scale X %", 100);
        fxAdd(L, "ADBE Slider Control", "Scale Y %", 100);
        fxAdd(L, "ADBE Slider Control", "Anchor X %", 50);
        fxAdd(L, "ADBE Slider Control", "Anchor Y %", 50);
        fxAdd(L, "ADBE Slider Control", "Offset X %", 0);
        fxAdd(L, "ADBE Slider Control", "Offset Y %", 0);
        fxAdd(L, "ADBE Slider Control", "Skew", 0);
        // the old Padding X / Y sliders became the four margins
        var pX = L.property("ADBE Effect Parade").property("Padding X"); if (pX) pX.remove();
        var pY = L.property("ADBE Effect Parade").property("Padding Y"); if (pY) pY.remove();
    }
    // contents: group "Box" (its transform = scale / anchor / offset / skew) holding a "Fill" and a "Stroke" group
    function buildBox(L, textName) {
        var root = L.property(RV), k;
        for (k = root.numProperties; k >= 1; k--) root.property(k).remove();
        var H = boxExpr(textName);
        root.addProperty("ADBE Vector Group");
        L.property(RV).property(1).name = "Box";
        var box = function () { return L.property(RV).property(1); };
        var round = "var rr = effect(\"Shape Type\")(1) == 2 ? Math.min(w, h) / 2 : effect(\"Roundness\")(1);\n";
        var parts = [["Fill", "ADBE Vector Graphic - Fill", "0"], ["Stroke", "ADBE Vector Graphic - Stroke", "effect(\"Stroke Distance\")(1)"]];
        for (k = 0; k < parts.length; k++) {
            box().property(V).addProperty("ADBE Vector Group");
            var gi = box().property(V).numProperties;
            box().property(V).property(gi).name = parts[k][0];
            var g = function () { return box().property(V).property(gi); };
            g().property(V).addProperty("ADBE Vector Shape - Rect");
            g().property(V).addProperty(parts[k][1]);
            var rect = g().property(V).property("ADBE Vector Shape - Rect"), d = parts[k][2];
            rect.property("ADBE Vector Rect Size").expression = H + "var d = " + d + ";\n[w + 2 * d, h + 2 * d];";
            rect.property("ADBE Vector Rect Position").expression = H + "c;";
            rect.property("ADBE Vector Rect Roundness").expression = H + round + "var d = " + d + ";\nMath.max(0, rr + (rr > 0 ? d : 0));";
            var paint = g().property(V).property(parts[k][1]);
            if (k === 0) {
                paint.property("ADBE Vector Fill Color").expression = "effect(\"Fill Color\")(1);";
                paint.property("ADBE Vector Fill Opacity").expression = "effect(\"Enable Fill\")(1) == 1 ? effect(\"Fill Opacity\")(1) : 0;";
            } else {
                paint.property("ADBE Vector Stroke Color").expression = "effect(\"Stroke Color\")(1);";
                paint.property("ADBE Vector Stroke Width").expression = "effect(\"Stroke Width\")(1);";
                paint.property("ADBE Vector Stroke Opacity").expression = "effect(\"Enable Stroke\")(1) == 1 ? effect(\"Stroke Opacity\")(1) : 0;";
                try {
                    var dash = g().property(V).property(parts[k][1]).property("ADBE Vector Stroke Dashes");
                    dash.addProperty("ADBE Vector Stroke Dash 1");
                    dash.addProperty("ADBE Vector Stroke Gap 1");
                    dash = g().property(V).property(parts[k][1]).property("ADBE Vector Stroke Dashes");
                    // Dash 0 = a solid line
                    dash.property("ADBE Vector Stroke Dash 1").expression = "var d = effect(\"Dash\")(1); d > 0 ? d : 100000;";
                    dash.property("ADBE Vector Stroke Gap 1").expression = "effect(\"Dash\")(1) > 0 ? effect(\"Gap\")(1) : 0;";
                } catch (eD) {}
            }
        }
        var tr = box().property(TG);
        tr.property("ADBE Vector Anchor").expression = H + "[c[0] + (effect(\"Anchor X %\")(1) - 50) / 100 * w, c[1] + (effect(\"Anchor Y %\")(1) - 50) / 100 * h];";
        tr.property("ADBE Vector Position").expression = H + "[c[0] + (effect(\"Anchor X %\")(1) - 50) / 100 * w + effect(\"Offset X %\")(1) / 100 * w, c[1] + (effect(\"Anchor Y %\")(1) - 50) / 100 * h + effect(\"Offset Y %\")(1) / 100 * h];";
        tr.property("ADBE Vector Scale").expression = "var u = effect(\"Uniform Scale %\")(1) / 100;\n[effect(\"Scale X %\")(1) * u, effect(\"Scale Y %\")(1) * u];";
        tr.property("ADBE Vector Skew").expression = "effect(\"Skew\")(1);";
    }
    function isTextBox(L) {
        try {
            var P = L.property("ADBE Effect Parade");
            return L instanceof ShapeLayer && !!(P.property("Padding X") || P.property("Margin Left"));
        } catch (e) { return false; }
    }
    function parentToText(L, text) {
        if (L.parent === text) return;
        var bl = L.locked; L.locked = false;
        L.parent = null;
        L.transform.anchorPoint.setValue([0, 0]); L.transform.position.setValue([0, 0]);
        L.setParentWithJump(text);  // box space = text space
        L.locked = bl;
    }
    T.textBox = function (o) {
        var c = MMW.comp(), made = 0, fixed = 0, i;
        // boxes selected (made before this version): new controls, relinked to the text layer right above
        var sel = c.selectedLayers;
        for (i = 0; i < sel.length; i++) {
            if (!isTextBox(sel[i])) continue;
            var above = sel[i].index > 1 ? c.layer(sel[i].index - 1) : null;
            if (above instanceof TextLayer) parentToText(sel[i], above);
            boxControls(sel[i], o);
            buildBox(sel[i], above instanceof TextLayer ? above.name : sel[i].name.replace(/ Box( \d+)?$/, ""));
            fixed++;
        }
        var list = [];
        for (i = 1; i <= c.numLayers; i++) if (c.layer(i) instanceof TextLayer && c.layer(i).selected) list.push(c.layer(i));
        if (!list.length && fixed) return "Updated " + fixed + " text box(es): new controls, linked to the text above.";
        if (!list.length) MMW.fail("Select text layers (or text boxes to update).");
        for (i = 0; i < list.length; i++) {
            var L = list[i];
            var bx = c.layers.addShape();
            bx.name = MMW.uniqueLayerName(c, L.name + " Box");
            bx.moveAfter(L);
            bx.transform.anchorPoint.setValue([0, 0]);
            bx.transform.position.setValue([0, 0]);
            bx.setParentWithJump(L);  // anchor / position [0,0] in the text's own space
            boxControls(bx, o);
            buildBox(bx, L.name);
            made++;
        }
        return "Created " + made + " text box(es)" + (fixed ? ", updated " + fixed : "") + ". Settings are in the box's Effect Controls.";
    };
})();
