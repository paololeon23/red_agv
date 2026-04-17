/**
 * Web App: POST JSON → primera hoja del libro (registro).
 * Si el script no está en el archivo de Hojas, define ID_DEL_LIBRO (id entre /d/ y /edit).
 * uid en JSON: solo servidor (idempotencia + GET test_red_verificar); no va a celdas.
 */
var ID_DEL_LIBRO = "";

function obtenerSpreadsheet_() {
  if (ID_DEL_LIBRO && String(ID_DEL_LIBRO).replace(/\s/g, "").length > 0) {
    return SpreadsheetApp.openById(String(ID_DEL_LIBRO).trim());
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error("Sin libro: crea el script desde la Hoja o rellena ID_DEL_LIBRO.");
  }
  return ss;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var p = e && e.parameter ? e.parameter : {};
  var cb = p.callback;
  if (p.test_red_verificar === "1" && p.uid) {
    var key = testRedUidKey_(String(p.uid).trim());
    var existe = PropertiesService.getScriptProperties().getProperty(key) != null;
    var out = JSON.stringify({ ok: true, existe: existe });
    if (cb) {
      return ContentService.createTextOutput(String(cb) + "(" + out + ");")
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: false, error: "Parametros invalidos" }))
    .setMimeType(ContentService.MimeType.JSON);
}

function testRedUidKey_(uid) {
  return "TEST_RED_UID_" + uid;
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    return jsonResponse_({ ok: false, error: "Servidor ocupado, reintenta" });
  }
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: "Sin cuerpo JSON" });
    }

    var raw = String(e.postData.contents).trim();
    var data = {};
    try {
      data = JSON.parse(raw);
    } catch (pe) {
      return jsonResponse_({ ok: false, error: "JSON invalido: " + pe.message });
    }

    if (data.mode === "test-red" || data.lugar) {
      var props = PropertiesService.getScriptProperties();
      var uid = data.uid != null ? String(data.uid).trim() : "";
      if (uid) {
        var ukey = testRedUidKey_(uid);
        if (props.getProperty(ukey)) {
          return jsonResponse_({ ok: true, message: "OK_IDEMPOTENTE", uid: uid });
        }
      }

      var ss = obtenerSpreadsheet_();
      var sheet = ss.getSheets()[0];

      if (sheet.getLastRow() === 0) {
        sheet.appendRow([
          "timestamp_servidor",
          "zona_lugar",
          "etapa",
          "campo",
          "mensaje",
          "hora_cliente",
          "con_internet",
          "ms_lentitud"
        ]);
      }

      sheet.appendRow([
        new Date(),
        data.lugar || "",
        data.etapa || "",
        data.campo || "",
        data.mensaje || "",
        data.hora || "",
        data.con_internet != null ? String(data.con_internet) : "",
        data.ms != null ? String(data.ms) : ""
      ]);

      if (uid) {
        props.setProperty(testRedUidKey_(uid), String(new Date().getTime()));
      }

      return jsonResponse_({ ok: true, message: "OK_GUARDADO_TEST_RED", uid: uid || null });
    }

    return jsonResponse_({ ok: false, error: "Modo no reconocido" });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  } finally {
    lock.releaseLock();
  }
}
