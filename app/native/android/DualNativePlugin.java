package com.hvsodream.dualplanner;

import android.Manifest;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CalendarContract;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import android.os.Handler;
import android.os.Looper;

import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import java.math.BigInteger;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.Collections;
import java.util.List;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

// DUAL Planner 앱 전용 플러그인(안드로이드). iOS의 DualNativePlugin.swift와 이름·돌려주는 모양을 맞춘다.
// 아직 없는 것: 위젯(widgetSave는 받기만 함), 공유로 받아 적기(takePending은 빈 목록), 오퍼 코드 교환(Play 스토어 앱에서 한다).
@CapacitorPlugin(
    name = "DualNative",
    permissions = {
        @Permission(alias = "calendar", strings = { Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR })
    }
)
public class DualNativePlugin extends Plugin {

    private String status() {
        PermissionState s = getPermissionState("calendar");
        if (s == PermissionState.GRANTED) return "granted";
        if (s == PermissionState.DENIED) return "denied";
        return "prompt";
    }

    private void resolveStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("status", status());
        call.resolve(r);
    }

    // { ask: true } 이면 권한을 묻는다
    @PluginMethod
    public void calendarAccess(PluginCall call) {
        boolean ask = Boolean.TRUE.equals(call.getBoolean("ask", false));
        if (!"prompt".equals(status()) || !ask) { resolveStatus(call); return; }
        requestPermissionForAlias("calendar", call, "calendarAsked");
    }

    @PermissionCallback
    private void calendarAsked(PluginCall call) {
        resolveStatus(call);
    }

    // { from: "YYYY-MM-DD", to: "YYYY-MM-DD" } → 서버 /cal 과 같은 모양
    @PluginMethod
    public void calendarEvents(PluginCall call) {
        JSObject out = new JSObject();
        JSArray events = new JSArray();
        if (!"granted".equals(status())) { out.put("events", events); out.put("status", status()); call.resolve(out); return; }
        SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        SimpleDateFormat hm = new SimpleDateFormat("HH:mm", Locale.US);
        SimpleDateFormat utc = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        utc.setTimeZone(TimeZone.getTimeZone("UTC"));
        String fromS = call.getString("from", ""), toS = call.getString("to", "");
        Date from, to;
        try { from = df.parse(fromS); to = df.parse(toS); } catch (Exception e) { call.reject("bad range"); return; }
        if (from == null || to == null) { call.reject("bad range"); return; }
        Uri.Builder b = CalendarContract.Instances.CONTENT_URI.buildUpon();
        ContentUris.appendId(b, from.getTime());
        ContentUris.appendId(b, to.getTime());
        String[] cols = { CalendarContract.Instances.TITLE, CalendarContract.Instances.BEGIN, CalendarContract.Instances.END, CalendarContract.Instances.ALL_DAY, CalendarContract.Instances.STATUS };
        int n = 0;
        try (Cursor c = getContext().getContentResolver().query(b.build(), cols, null, null, CalendarContract.Instances.BEGIN + " ASC")) {
            while (c != null && c.moveToNext() && n < 400) {
                if (!c.isNull(4) && c.getInt(4) == CalendarContract.Events.STATUS_CANCELED) continue;
                String title = c.getString(0);
                if (title == null || title.isEmpty()) title = "(제목 없음)";
                long begin = c.getLong(1), end = c.isNull(2) ? begin : c.getLong(2);
                boolean allDay = c.getInt(3) != 0;
                if (allDay) {
                    // 종일 일정은 UTC 자정 기준으로 적혀 있다. 끝 날짜는 포함하지 않는다
                    long d = begin;
                    do {
                        String day = utc.format(new Date(d));
                        if (day.compareTo(fromS) >= 0 && day.compareTo(toS) < 0) {
                            JSObject e = new JSObject();
                            e.put("date", day); e.put("start", ""); e.put("end", ""); e.put("title", title); e.put("allDay", true);
                            events.put(e); n++;
                        }
                        d += 86400000L;
                    } while (d < end && n < 400);
                } else {
                    JSObject e = new JSObject();
                    e.put("date", df.format(new Date(begin))); e.put("start", hm.format(new Date(begin))); e.put("end", hm.format(new Date(end))); e.put("title", title); e.put("allDay", false);
                    events.put(e); n++;
                }
            }
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); return; }
        out.put("events", events); out.put("status", "granted");
        call.resolve(out);
    }

    // { date: "YYYY-MM-DD", start: "HH:mm", minutes, title, alarm } → 기본 캘린더에 일정 하나
    @PluginMethod
    public void calendarAdd(PluginCall call) {
        JSObject out = new JSObject();
        if (!"granted".equals(status())) { out.put("ok", false); out.put("status", status()); call.resolve(out); return; }
        Date st;
        try { st = new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).parse(call.getString("date", "") + " " + call.getString("start", "")); } catch (Exception e) { call.reject("bad time"); return; }
        if (st == null) { call.reject("bad time"); return; }
        long calId = -1;
        String[] cols = { CalendarContract.Calendars._ID, CalendarContract.Calendars.IS_PRIMARY };
        String where = CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL + " >= " + CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR + " AND " + CalendarContract.Calendars.VISIBLE + " = 1";
        try (Cursor c = getContext().getContentResolver().query(CalendarContract.Calendars.CONTENT_URI, cols, where, null, null)) {
            while (c != null && c.moveToNext()) {
                if (calId < 0) calId = c.getLong(0);
                if (c.getInt(1) == 1) { calId = c.getLong(0); break; }
            }
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); return; }
        if (calId < 0) { call.reject("no calendar"); return; }
        Integer minutes = call.getInt("minutes", 60);
        ContentValues v = new ContentValues();
        v.put(CalendarContract.Events.CALENDAR_ID, calId);
        v.put(CalendarContract.Events.TITLE, call.getString("title", ""));
        v.put(CalendarContract.Events.DTSTART, st.getTime());
        v.put(CalendarContract.Events.DTEND, st.getTime() + (minutes == null ? 60 : minutes) * 60000L);
        v.put(CalendarContract.Events.EVENT_TIMEZONE, TimeZone.getDefault().getID());
        try {
            Uri u = getContext().getContentResolver().insert(CalendarContract.Events.CONTENT_URI, v);
            if (u == null) { call.reject("insert failed"); return; }
            long id = ContentUris.parseId(u);
            Integer alarm = call.getInt("alarm");
            if (alarm != null) {
                ContentValues r = new ContentValues();
                r.put(CalendarContract.Reminders.EVENT_ID, id);
                r.put(CalendarContract.Reminders.MINUTES, alarm);
                r.put(CalendarContract.Reminders.METHOD, CalendarContract.Reminders.METHOD_ALERT);
                getContext().getContentResolver().insert(CalendarContract.Reminders.CONTENT_URI, r);
            }
            out.put("ok", true); out.put("id", String.valueOf(id));
            call.resolve(out);
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }

    // 위젯은 아직 없다. 웹이 부르는 대로 받기만 한다
    @PluginMethod
    public void widgetSave(PluginCall call) {
        call.resolve();
    }

    // 위젯 체크·공유로 들어온 것: 아직 없으니 늘 빈 목록
    @PluginMethod
    public void takePending(PluginCall call) {
        JSObject out = new JSObject();
        out.put("checks", new JSArray()); out.put("picks", new JSArray()); out.put("shared", new JSArray());
        call.resolve(out);
    }

    // { url } → 다른 앱 열기(claude://…). 못 열면 ok=false
    @PluginMethod
    public void openUrl(PluginCall call) {
        JSObject out = new JSObject();
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(call.getString("url", "")));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            out.put("ok", true);
        } catch (Exception e) { out.put("ok", false); }
        call.resolve(out);
    }


    // ── 로그인 ──
    // Google: 기기의 계정 선택 창(Credential Manager). 받은 id_token의 대상은 웹 클라이언트 ID라 서버가 그대로 검증한다.
    // Play 서명 키·업로드 키의 SHA-1을 Google Cloud의 Android 클라이언트(패키지 이름 같게)에 등록해 둬야 창이 뜬다.
    @PluginMethod
    public void googleSignIn(PluginCall call) {
        String clientId = call.getString("clientId", "");
        if (clientId == null || clientId.isEmpty()) { call.reject("no client id"); return; }
        GetSignInWithGoogleOption opt = new GetSignInWithGoogleOption.Builder(clientId).build();
        GetCredentialRequest req = new GetCredentialRequest.Builder().addCredentialOption(opt).build();
        CredentialManager cm = CredentialManager.create(getContext());
        cm.getCredentialAsync(getActivity(), req, null, ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse res) {
                    Credential c = res.getCredential();
                    if (c instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                        try {
                            GoogleIdTokenCredential g = GoogleIdTokenCredential.createFrom(c.getData());
                            JSObject o = new JSObject();
                            o.put("idToken", g.getIdToken());
                            o.put("name", g.getDisplayName() == null ? "" : g.getDisplayName());
                            call.resolve(o);
                        } catch (Exception e) { call.reject("bad credential: " + e.getMessage()); }
                    } else call.reject("unexpected credential");
                }
                @Override
                public void onError(GetCredentialException e) {
                    if (e instanceof GetCredentialCancellationException) call.reject("canceled");
                    else call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
                }
            });
    }

    // Apple: 안드로이드에는 기기 Apple 로그인이 없어, 웹과 같은 Services ID로 브라우저(Custom Tab)에서 로그인하고
    // 서버(/auth/apple/return)가 dualplanner://auth/apple?… 로 앱에 돌려준다. 같은 팀이라 아이폰과 같은 계정으로 잡힌다.
    private static final String APPLE_CLIENT = "com.contenthibi.dualplanner.web";
    private static final String APPLE_RETURN = "https://api.contenthibi.com/auth/apple/return";
    private PluginCall appleCall;
    private String appleState = "";

    @PluginMethod
    public void appleSignIn(PluginCall call) {
        if (appleCall != null) { appleCall.reject("canceled"); }
        appleCall = call;
        appleState = new BigInteger(96, new SecureRandom()).toString(16);
        String url = "https://appleid.apple.com/auth/authorize?client_id=" + Uri.encode(APPLE_CLIENT)
            + "&redirect_uri=" + Uri.encode(APPLE_RETURN)
            + "&response_type=" + Uri.encode("code id_token") + "&response_mode=form_post"
            + "&scope=" + Uri.encode("name email") + "&state=" + appleState;
        try {
            new CustomTabsIntent.Builder().build().launchUrl(getActivity(), Uri.parse(url));
        } catch (Exception e) {
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                getActivity().startActivity(i);
            } catch (Exception e2) { appleCall = null; call.reject("no browser"); }
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        Uri u = intent == null ? null : intent.getData();
        if (u == null || !"dualplanner".equals(u.getScheme()) || !"auth".equals(u.getHost())) return;
        PluginCall c = appleCall; appleCall = null;
        if (c == null) return;
        String err = u.getQueryParameter("error");
        if (err != null && !err.isEmpty()) { c.reject("user_cancelled_authorize".equals(err) ? "canceled" : err); return; }
        if (!appleState.equals(u.getQueryParameter("state"))) { c.reject("bad state"); return; }
        String tok = u.getQueryParameter("id_token");
        if (tok == null || tok.isEmpty()) { c.reject("no token"); return; }
        JSObject o = new JSObject();
        o.put("idToken", tok);
        String nm = u.getQueryParameter("name");
        o.put("name", nm == null ? "" : nm);
        c.resolve(o);
    }

    // 브라우저를 그냥 닫고 돌아오면 기다리던 로그인을 취소로 끝낸다(돌아오는 주소가 먼저 오면 위에서 이미 끝남)
    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (appleCall == null) return;
        final PluginCall waiting = appleCall;
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            if (appleCall == waiting) { appleCall = null; waiting.reject("canceled"); }
        }, 2500);
    }

    // ── 속지: Google Play 결제. 1년치 속지(sokji1y)는 일회성 상품이고, 해마다 다시 살 수 있게 다음에 살 때 이전 구매를 소비한다 ──
    // 돌려주는 모양은 iOS와 같다: { status: ok|pending|canceled|none|error, tx: [{ id, d, rv }], price, store, message }
    private BillingClient billing;
    private PluginCall buyCall;
    private JSArray buyPrior = new JSArray();

    private BillingClient billing() {
        if (billing == null) {
            billing = BillingClient.newBuilder(getContext())
                .setListener(this::onPurchases)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .build();
        }
        return billing;
    }

    private interface Ready { void run(BillingClient b); }

    private void withBilling(PluginCall call, Ready ok) {
        BillingClient b = billing();
        if (b.isReady()) { ok.run(b); return; }
        b.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult r) {
                if (r.getResponseCode() == BillingClient.BillingResponseCode.OK) ok.run(b);
                else { JSObject o = new JSObject(); o.put("status", "none"); o.put("message", "billing " + r.getResponseCode() + " " + r.getDebugMessage()); o.put("tx", new JSArray()); call.resolve(o); }
            }
            @Override
            public void onBillingServiceDisconnected() { }
        });
    }

    private static JSObject txOf(Purchase p) {
        JSObject t = new JSObject();
        String id = p.getOrderId();
        t.put("id", id != null && !id.isEmpty() ? id : "gp:" + Integer.toHexString(p.getPurchaseToken().hashCode()));
        t.put("d", new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(p.getPurchaseTime())));
        t.put("rv", false);
        return t;
    }

    private boolean isOurs(Purchase p, String id) { return p.getProducts() != null && p.getProducts().contains(id); }

    private void ack(BillingClient b, Purchase p) {
        if (p.getPurchaseState() != Purchase.PurchaseState.PURCHASED || p.isAcknowledged()) return;
        b.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(), r -> { });
    }

    private void productDetails(BillingClient b, String id, java.util.function.BiConsumer<ProductDetails, String> done) {
        QueryProductDetailsParams q = QueryProductDetailsParams.newBuilder().setProductList(Collections.singletonList(
            QueryProductDetailsParams.Product.newBuilder().setProductId(id).setProductType(BillingClient.ProductType.INAPP).build())).build();
        b.queryProductDetailsAsync(q, (r, res) -> {
            List<ProductDetails> l = res == null ? null : res.getProductDetailsList();
            if (r.getResponseCode() != BillingClient.BillingResponseCode.OK || l == null || l.isEmpty()) { done.accept(null, "product " + r.getResponseCode() + " " + r.getDebugMessage()); return; }
            done.accept(l.get(0), "");
        });
    }

    private static String priceOf(ProductDetails d) {
        ProductDetails.OneTimePurchaseOfferDetails o = d == null ? null : d.getOneTimePurchaseOfferDetails();
        return o == null ? "" : o.getFormattedPrice();
    }

    // { id } → 가격과 아직 소비하지 않은 구매(= 가장 최근 속지). 앱을 열 때마다 부른다
    @PluginMethod
    public void iapList(PluginCall call) {
        String id = call.getString("id", "sokji1y");
        withBilling(call, b -> productDetails(b, id, (d, err) -> b.queryPurchasesAsync(
            QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(), (r, ps) -> {
                JSArray tx = new JSArray();
                if (ps != null) for (Purchase p : ps) if (isOurs(p, id) && p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) { ack(b, p); tx.put(txOf(p)); }
                JSObject o = new JSObject();
                o.put("status", "ok"); o.put("tx", tx); o.put("price", priceOf(d)); o.put("store", "play");
                if (!err.isEmpty()) o.put("message", err);
                call.resolve(o);
            })));
    }

    @PluginMethod
    public void iapRestore(PluginCall call) { iapList(call); }

    @PluginMethod
    public void iapBuy(PluginCall call) {
        String id = call.getString("id", "sokji1y");
        withBilling(call, b -> productDetails(b, id, (d, err) -> {
            if (d == null) { JSObject o = new JSObject(); o.put("status", "none"); o.put("message", err); o.put("tx", new JSArray()); call.resolve(o); return; }
            // 지난번에 산 속지가 아직 소비되지 않았으면 먼저 소비한다(그 거래는 결과에 같이 넣어 기록이 빠지지 않게)
            b.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(), (r, ps) -> {
                JSArray prior = new JSArray();
                java.util.List<Purchase> owned = new java.util.ArrayList<>();
                if (ps != null) for (Purchase p : ps) if (isOurs(p, id) && p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) { owned.add(p); prior.put(txOf(p)); }
                final int[] left = { owned.size() };
                Runnable launch = () -> getActivity().runOnUiThread(() -> {
                    buyCall = call; buyPrior = prior;
                    BillingFlowParams fp = BillingFlowParams.newBuilder().setProductDetailsParamsList(Collections.singletonList(
                        BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(d).build())).build();
                    BillingResult lr = b.launchBillingFlow(getActivity(), fp);
                    if (lr.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                        buyCall = null;
                        JSObject o = new JSObject(); o.put("tx", prior);
                        o.put("status", lr.getResponseCode() == BillingClient.BillingResponseCode.USER_CANCELED ? "canceled" : "error");
                        o.put("message", "launch " + lr.getResponseCode() + " " + lr.getDebugMessage());
                        call.resolve(o);
                    }
                });
                if (left[0] == 0) { launch.run(); return; }
                for (Purchase p : owned) b.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(), (cr, tok) -> {
                    synchronized (left) { if (--left[0] == 0) launch.run(); }
                });
            });
        }));
    }

    private void onPurchases(BillingResult r, List<Purchase> ps) {
        PluginCall c = buyCall; buyCall = null;
        JSArray tx = new JSArray();
        boolean pending = false;
        if (ps != null) for (Purchase p : ps) {
            if (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) { ack(billing(), p); tx.put(txOf(p)); }
            else if (p.getPurchaseState() == Purchase.PurchaseState.PENDING) pending = true;
        }
        if (c == null) { if (tx.length() > 0) notifyListeners("iapUpdate", new JSObject()); return; }
        try { for (int i = 0; i < buyPrior.length(); i++) tx.put(buyPrior.get(i)); } catch (Exception e) { }
        JSObject o = new JSObject();
        int code = r.getResponseCode();
        String st = code == BillingClient.BillingResponseCode.OK ? (tx.length() > 0 ? "ok" : pending ? "pending" : "error")
            : code == BillingClient.BillingResponseCode.USER_CANCELED ? "canceled" : "error";
        o.put("status", st); o.put("tx", tx);
        if (!"ok".equals(st)) o.put("message", "purchase " + code + " " + r.getDebugMessage());
        c.resolve(o);
    }
}
