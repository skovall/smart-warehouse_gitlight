package com.smartwarehouse.app;
import android.app.*;
import android.os.*;
import android.content.*;
import android.speech.*;
import android.speech.tts.*;
import android.widget.*;
import android.view.*;
import org.json.*;
import java.net.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import com.google.zxing.integration.android.IntentIntegrator;
import com.google.zxing.integration.android.IntentResult;
public class MainActivity extends Activity {
    LinearLayout root;
    EditText api,actual;
    Spinner address,target,productChoice;
    final List<String> cellAddresses=new ArrayList<>();
    final List<String> productCodes=new ArrayList<>(), productNames=new ArrayList<>(), originalCodes=new ArrayList<>();
    LinearLayout taskList;
    String listSnapshot="";
    boolean polling=false;
    final Handler pollHandler=new Handler(Looper.getMainLooper());
    final ExecutorService healthWorker=Executors.newSingleThreadExecutor();
    boolean healthBusy=false;
    final Runnable healthTick=new Runnable() { public void run() {
        if(!healthBusy && !isFinishing()) {
            healthBusy=true;
            final String url=base+"/health/mobile";
            healthWorker.submit(()->{
                HttpURLConnection c=null;
                try {
                    c=(HttpURLConnection)new URL(url).openConnection();
                    c.setRequestMethod("POST");
                    c.setConnectTimeout(2000); c.setReadTimeout(2000);
                    c.getResponseCode();
                } catch(Exception ignored) {} finally {
                    if(c!=null)c.disconnect();
                    runOnUiThread(()->healthBusy=false);
                }
            });
        }
        pollHandler.postDelayed(this,5000);
    }};
    final Runnable pollTick=new Runnable() { public void run() { pollStatus(); pollHandler.postDelayed(this,4000); } };
    TextView message,codeView,screenTitle,sectionHeading,categoryDescription;
    ScrollView pageScroll;
    JSONObject lastState;
    ListPopupWindow choicePopup;
    Button connectButton;
    Button settingsToggle;
    LinearLayout connectionSettings;
    Toast activeToast;
    String lastError="";
    long lastErrorAt=0;
    boolean foregroundBusy=false, connectionError=false;
    JSONObject task;
    String code="",scanMode="product",base;
    TextToSpeech tts;
    boolean ready=false, sending=false;
    String filter="pending";
    int screenVersion=0;
    ExecutorService worker=Executors.newSingleThreadExecutor();
    interface Result {
        void accept(JSONObject j)throws Exception;
    }
    public void onCreate(Bundle b) {
        super.onCreate(b);
        base=getPreferences(0).getString("api","http://127.0.0.1:8000");
        tts=new TextToSpeech(this,s-> {
            if(s==TextToSpeech.SUCCESS)ready=tts.setLanguage(new Locale("ru","RU"))>=0;
        });
        home();
    }
    int dp(int n) {
        return Math.round(n*getResources().getDisplayMetrics().density);
    }
    android.graphics.drawable.GradientDrawable bg(int color,int border) {
        android.graphics.drawable.GradientDrawable d=new android.graphics.drawable.GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(10));
        d.setStroke(dp(1),border);
        return d;
    }
    void layout(String title) {
        screenVersion++;
        if(choicePopup!=null)choicePopup.dismiss();
        if(activeToast!=null)activeToast.cancel();
        connectButton=null;sectionHeading=null;categoryDescription=null;
        connectionError=false;
        ScrollView scroll=new ScrollView(this);
        pageScroll=scroll;
        root=new LinearLayout(this);
        root.setOrientation(1);
        root.setPadding(dp(16),dp(20),dp(16),dp(24));
        scroll.setBackgroundColor(0xfff3f5f7);
        scroll.addView(root);
        setContentView(scroll);
        TextView h=text(title);
        screenTitle=h;
        h.setTextSize(25);
        h.setTypeface(null,1);
        message=text("");
        message.setVisibility(View.GONE);
    }
    TextView text(String s) {
        TextView v=new TextView(this);
        v.setText(s);
        v.setTextColor(0xff173b39);
        v.setTextSize(17);
        v.setPadding(dp(4),dp(8),dp(4),dp(8));
        root.addView(v);
        return v;
    }
    void status(TextView v,String s,boolean ok) {
        v.setText(s);
        v.setVisibility(View.VISIBLE);
        v.setTextColor(ok?0xff176b59:0xffa12626);
        v.setBackground(bg(ok?0xffe2f4e9:0xfffde8e8,ok?0xffa6d6b8:0xffe6aaaa));
        v.setPadding(dp(12),dp(12),dp(12),dp(12));
        v.setTypeface(null,1);
    }
    void fieldError(EditText e,String s) {
        e.setError(s);
        e.setBackground(bg(0xfffff1f1,0xffba3535));
    }
    void clearField(EditText e) {
        e.setError(null);
        e.setBackground(bg(0xffffffff,0xffccd5d5));
    }
    void error(String s) {
        status(message,s,false);
        long time=SystemClock.elapsedRealtime();
        if(s.equals(lastError)&&time-lastErrorAt<3500)return;
        if(activeToast!=null)activeToast.cancel();
        activeToast=Toast.makeText(this,s,Toast.LENGTH_LONG);
        activeToast.show();lastError=s;lastErrorAt=time;
    }
    EditText edit(String s) {
        EditText e=new EditText(this);
        e.setText(s);
        e.setTextColor(0xff172d32);
        e.setSingleLine(true);
        e.setPadding(dp(12),dp(10),dp(12),dp(10));
        e.setBackground(bg(0xffffffff,0xffccd5d5));
        root.addView(e);
        return e;
    }
    Button button(String s,Runnable r) {
        Button b=new Button(this);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextColor(0xffffffff);
        android.graphics.drawable.StateListDrawable states=new android.graphics.drawable.StateListDrawable();
        states.addState(new int[]{android.R.attr.state_pressed},bg(0xff0c493e,0xff8ad4be));
        states.addState(new int[]{},bg(0xff176b59,0xff176b59));
        b.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x66ffffff),states,null));
        b.setMinHeight(dp(48));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);
        lp.setMargins(0,dp(6),0,dp(6));
        root.addView(b,lp);
        b.setOnClickListener(v->{if(foregroundBusy)return;v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);r.run();});
        return b;
    }
    void setForegroundBusy(boolean busy) {
        foregroundBusy=busy;
        enableButtons(root,!busy);
        if(connectButton!=null)connectButton.setText(busy?"Обновление…":"Обновить задания");
    }
    Button secondaryButton(String label,Runnable action) {
        Button b=button(label,action);
        android.graphics.drawable.StateListDrawable states=new android.graphics.drawable.StateListDrawable();
        states.addState(new int[]{android.R.attr.state_pressed},bg(0xffcbd0d6,0xffaeb7bd));
        states.addState(new int[]{},bg(0xffe5e7eb,0xffd1d5db));
        b.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x22505d67),states,null));
        b.setTextColor(0xff5b6670);b.setTextSize(15);b.setMinHeight(dp(44));
        return b;
    }
    void enableButtons(View view,boolean enabled) {
        if(view instanceof Button) {view.setEnabled(enabled);view.setAlpha(enabled?1f:0.55f);}
        if(view instanceof android.view.ViewGroup) {
            android.view.ViewGroup group=(android.view.ViewGroup)view;
            for(int i=0;i<group.getChildCount();i++)enableButtons(group.getChildAt(i),enabled);
        }
    }
    // The collapsed hint is not an item in the compact selection popup.
    Spinner dropdown(String hint,List<String> labels) {
        Spinner v=new Spinner(this,Spinner.MODE_DROPDOWN) {
            @Override public boolean performClick() {
                if(foregroundBusy)return true;
                if(labels.isEmpty()) {error("Список пока пуст. Обновите задания.");return true;}
                ListPopupWindow popup=new ListPopupWindow(MainActivity.this);
                if(choicePopup!=null)choicePopup.dismiss();
                choicePopup=popup;
                popup.setOnDismissListener(()->{if(choicePopup==popup)choicePopup=null;});
                ArrayAdapter<String> rows=new ArrayAdapter<String>(MainActivity.this,android.R.layout.simple_list_item_1,new ArrayList<>(labels)) {
                    @Override public View getView(int position,View convertView,android.view.ViewGroup parent) {
                        TextView row=(TextView)super.getView(position,convertView,parent);
                        row.setTextColor(0xff173b39);row.setTextSize(17);row.setMinHeight(dp(48));
                        row.setPadding(dp(12),dp(10),dp(12),dp(10));
                        return row;
                    }
                };
                popup.setAdapter(rows);popup.setAnchorView(this);popup.setModal(true);
                popup.setWidth(Math.max(getWidth(),dp(220)));
                int limit=Math.min(dp(360),(int)(getResources().getDisplayMetrics().heightPixels*0.46f));
                popup.setHeight(Math.min(limit,labels.size()*dp(48)+dp(8)));
                popup.setInputMethodMode(PopupWindow.INPUT_METHOD_NOT_NEEDED);
                popup.setBackgroundDrawable(bg(0xffffffff,0xffccd5d5));
                popup.setOnItemClickListener((parent,view,position,id)->{setSelection(position+1);popup.dismiss();});
                popup.show();
                int selected=getSelectedItemPosition()-1;
                if(selected>=0)popup.setSelection(selected);
                return true;
            }
        };
        List<String> options=new ArrayList<>();
        options.add(hint);
        options.addAll(labels);
        ArrayAdapter<String> adapter=new ArrayAdapter<>(this,android.R.layout.simple_spinner_item,options);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        v.setAdapter(adapter);
        v.setPadding(dp(12),dp(8),dp(12),dp(8));
        v.setMinimumHeight(dp(48));
        root.addView(v,new LinearLayout.LayoutParams(-1,-2));
        return v;
    }
    String selectedValue(Spinner spinner,List<String> values) {
        int i=spinner.getSelectedItemPosition()-1;
        return i>=0&&i<values.size()?values.get(i):"";
    }
    void markChoice(Spinner spinner,boolean ok) {
        spinner.setBackgroundTintList(android.content.res.ColorStateList.valueOf(ok?0xff176b59:0xffba3535));
    }
    void watchAddress(Spinner spinner,String expected) {
        spinner.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            public void onItemSelected(AdapterView<?> parent,View view,int position,long id) {
                markChoice(spinner,position==0||selectedValue(spinner,cellAddresses).equals(expected));
            }
            public void onNothingSelected(AdapterView<?> parent) { }
        });
    }
    void selectScanned(Spinner spinner,List<String> values,String value) {
        int i=values.indexOf(value);
        spinner.setSelection(i+1);
    }
    boolean validate(boolean move,boolean pick) {
        boolean ok=true;
        clearField(actual);
        String expected=addr(task,"source");
        if(expected.isEmpty())expected=addr(task,"target");
        boolean addressOk=selectedValue(address,cellAddresses).equals(expected);
        markChoice(address,addressOk);
        if(!addressOk)ok=false;
        if(move) {
            boolean targetOk=selectedValue(target,cellAddresses).equals(addr(task,"target"));
            markChoice(target,targetOk);
            if(!targetOk)ok=false;
        }
        try {
            int n=Integer.parseInt(actual.getText().toString());
            if(n<=0||n>task.optInt("qty"))throw new NumberFormatException();
        }catch(NumberFormatException e) {
            fieldError(actual,"Введите количество от 1 до "+task.optInt("qty"));
            ok=false;
        }
        if(pick) {
            code=selectedValue(productChoice,productCodes);
            boolean productOk=!code.isEmpty()&&code.equals(expectedCode(task));
            markChoice(productChoice,productOk);
            if(!productOk) {
                status(codeView,"Выберите или отсканируйте правильный товар",false);
                ok=false;
            }
        }
        if(!ok)error("Проверьте выделенные поля: адрес, товар и количество");
        return ok;
    }
    void call(String path,JSONObject body,Result result) { call(path,body,result,false); }
    void call(String path,JSONObject body,Result result,boolean quiet) {
        if(!quiet) {
            if(foregroundBusy)return;
            setForegroundBusy(true);
        }
        String url=base+path;
        int version=screenVersion;
        worker.submit(()-> {
            HttpURLConnection c=null;
            try {
                c=(HttpURLConnection)new URL(url).openConnection();
                c.setConnectTimeout(5000);
                c.setReadTimeout(5000);
                if(body!=null) {
                    c.setRequestMethod("POST");
                    c.setDoOutput(true);
                    c.setRequestProperty("Content-Type","application/json");
                    try(OutputStream o=c.getOutputStream()) {
                        o.write(body.toString().getBytes("UTF-8"));
                    }
                }int status=c.getResponseCode();
                InputStream in=status<400?c.getInputStream():c.getErrorStream();
                ByteArrayOutputStream bytes=new ByteArrayOutputStream();
                byte[] buf=new byte[4096];
                int n;
                while((n=in.read(buf))!=-1)bytes.write(buf,0,n);
                in.close();
                JSONObject j=new JSONObject(bytes.toString("UTF-8"));
                c.disconnect();
                runOnUiThread(()-> {
                    if(body!=null)sending=false;
                    if(quiet)polling=false;
                    else setForegroundBusy(false);
                    if(version!=screenVersion)return;
                    try {
                        if(status>=400)throw new Exception(j.optString("detail"));
                        if(connectionError) {message.setVisibility(View.GONE);connectionError=false;}
                        result.accept(j);
                    }catch(Exception e) {
                        if(!quiet)error(e.getMessage());
                    }
                });
            }catch(Exception e) {
                runOnUiThread(()-> {
                    if(body!=null)sending=false;
                    if(quiet)polling=false;else setForegroundBusy(false);
                    if(version!=screenVersion)return;
                    connectionError=true;
                    if(quiet)status(message,"Нет связи с сервером. Проверьте подключение и повторите.",false);
                    else error("Нет связи с сервером. Проверьте подключение и повторите.");
                });
            }finally {
                if(c!=null)c.disconnect();
            }
        });
    }
    String kind(JSONObject t) {
        switch(t.optString("kind")) {
            case "place":return "Размещение";
            case "move":return "Перемещение";
            default:return "Отбор";
        }
    }
    String addr(JSONObject t,String k) {
        return t.isNull(k)?"":t.optString(k);
    }
    void home() {
        task=null;
        layout("Кладовщик · "+sectionTitle());
        text("Выберите задание и следуйте подсказкам.");
        connectButton=button("Обновить задания",()->{filter="pending";home();});
        button("🎙 Остатки голосом",()->voice());
        button("Ожидающие задания",()->selectCategory("pending"));
        button("Заявки на отмену",()->selectCategory("cancel_requested"));
        button("Выполненные задания",()->selectCategory("done"));
        button("Отменённые задания",()->selectCategory("cancelled"));
        sectionHeading=text(sectionTitle());
        sectionHeading.setTextSize(22);sectionHeading.setTypeface(null,1);
        categoryDescription=text("Здесь заявки, которые ещё ожидают решения оператора.");
        categoryDescription.setVisibility(filter.equals("cancel_requested")?View.VISIBLE:View.GONE);
        taskList=new LinearLayout(this);
        taskList.setOrientation(1);
        root.addView(taskList);
        connectionSettings=new LinearLayout(this);
        connectionSettings.setOrientation(1);
        settingsToggle=secondaryButton("Настройки подключения ▾",()-> {
            boolean open=connectionSettings.getVisibility()!=View.VISIBLE;
            connectionSettings.setVisibility(open?View.VISIBLE:View.GONE);
            settingsToggle.setText(open?"Скрыть настройки подключения ▴":"Настройки подключения ▾");
        });
        root.addView(connectionSettings);
        LinearLayout mainPage=root;
        root=connectionSettings;
        text("Адрес сервера");
        api=edit(base);
        api.setHint("http://IP-компьютера:8000");
        TextView help=text("Для USB: 127.0.0.1. Для Wi-Fi введите текущий адрес из окна start_wifi.bat на компьютере.");
        help.setTextColor(0xff707980);help.setTextSize(14);
        secondaryButton("Адрес для USB",()->api.setText("http://127.0.0.1:8000"));
        secondaryButton("Последний адрес Wi-Fi",()-> {
            api.setText(getPreferences(0).getString("wifi_api",""));
            api.setHint("http://IP-компьютера:8000");api.requestFocus();
        });
        secondaryButton("Применить адрес",()->applyConnection());
        root=mainPage;
        connectionSettings.setVisibility(View.GONE);
        listSnapshot="";
        call("/state",null,j-> {
            status(message,"Сервер подключён",true);
            renderTaskList(j);
        });
    }
    void applyConnection() {
        String next=api.getText().toString().trim().replaceAll("/+$","");
        try {
            URL url=new URL(next);
            if(!Arrays.asList("http","https").contains(url.getProtocol())||url.getHost().isEmpty())throw new Exception();
        }catch(Exception e) {error("Введите адрес вида http://IP-компьютера:8000");return;}
        if(!base.equals(next))lastState=null;
        base=next;
        getPreferences(0).edit().putString("api",base).apply();
        if(!base.contains("127.0.0.1")&&!base.contains("localhost"))getPreferences(0).edit().putString("wifi_api",base).apply();
        filter="pending";home();
    }
    void selectCategory(String category) {
        if(foregroundBusy)return;
        filter=category;listSnapshot="";
        screenTitle.setText("Кладовщик · "+sectionTitle());
        sectionHeading.setText(sectionTitle());
        categoryDescription.setVisibility(filter.equals("cancel_requested")?View.VISIBLE:View.GONE);
        if(lastState!=null) {
            try {renderTaskList(lastState);} catch(Exception e) {error("Не удалось обновить список заданий");}
            if(!polling&&!sending) {
                polling=true;
                call("/state",null,j->renderTaskList(j),true);
            }
        } else call("/state",null,j->renderTaskList(j));
    }
    String sectionTitle() {
        switch(filter) {
            case "cancel_requested":return "Заявки на отмену";
            case "done":return "Выполненные задания";
            case "cancelled":return "Отменённые задания";
            default:return "Ожидающие задания";
        }
    }
    String expectedCode(JSONObject t) { return t.optString("scan_code",t.optString("code")); }
    String taskStatus(JSONObject t) {
        switch(t.optString("status")) {
            case "done":case "partial":return "Готово";
            case "cancelled":return "Отменено оператором";
            case "cancel_requested":return "Ожидает решения оператора";
            default:return "rejected".equals(t.optString("cancel_decision"))?"Отмена отклонена — выполнить задание":"Ожидает";
        }
    }
    void renderTaskList(JSONObject j)throws Exception {
        lastState=j;
        cellAddresses.clear();
        JSONArray cells=j.getJSONArray("cells");
        for(int i=0;i<cells.length();i++)cellAddresses.add(cells.getJSONObject(i).getString("address"));
        Collections.sort(cellAddresses,AddressOrder::compare);
        productCodes.clear(); productNames.clear(); originalCodes.clear();
        JSONArray products=j.getJSONArray("products");
        List<JSONObject> catalog=new ArrayList<>();
        for(int i=0;i<products.length();i++)catalog.add(products.getJSONObject(i));
        catalog.sort((a,b)->a.optString("name").compareToIgnoreCase(b.optString("name")));
        for(JSONObject p:catalog) {
            productCodes.add(expectedCode(p)); originalCodes.add(p.getString("code"));
            productNames.add(p.getString("name")+" · "+expectedCode(p));
        }
        JSONArray a=j.getJSONArray("tasks");
        String snapshot=filter+":"+a.toString();
        if(snapshot.equals(listSnapshot))return;
        listSnapshot=snapshot;
        final ScrollView scroll=pageScroll;
        final int scrollY=scroll.getScrollY(),version=screenVersion;
        // Keep enough space for the current viewport even when the new list is shorter.
        root.setMinimumHeight(scrollY+scroll.getHeight());
        taskList.removeAllViews();
        LinearLayout page=root;
        root=taskList;
        try {
            int count=0;
            for(int i=0;i<a.length();i++) {
                JSONObject t=a.getJSONObject(i);
                String state=t.optString("status");
                if(!(filter.equals(state)||(filter.equals("done")&&state.equals("partial"))))continue;
                count++;
                String amount=Arrays.asList("done","partial").contains(state)?"Факт: "+t.optInt("actual"):"План: "+t.optInt("qty");
                String caption=(filter.equals("cancel_requested")?"Заявка на отмену задания №":"№")+t.optInt("id")+" · "+kind(t)+"\n"+t.optString("name")+" · "+amount+" шт. · "+taskStatus(t);
                if(filter.equals("cancel_requested"))caption+="\nПричина: "+(addr(t,"cancel_reason").isEmpty()?"Не указана":addr(t,"cancel_reason"));
                button(caption,()->show(t));
            }
            if(count==0)text(filter.equals("cancel_requested")?"Нет заявок, ожидающих решения оператора":"В разделе «"+sectionTitle()+"» пока нет заданий");
        } finally { root=page; }
        scroll.post(()->{if(version==screenVersion)scroll.scrollTo(0,scrollY);});
    }
    void pollStatus() {
        if(polling||sending||foregroundBusy||isFinishing())return;
        if(task!=null&&Arrays.asList("done","partial").contains(task.optString("status")))return;
        polling=true;
        if(task==null) {
            call("/state",null,j->renderTaskList(j),true);
        } else {
            int id=task.optInt("id");
            call("/tasks/"+id,null,j->{
                if(task==null||task.optInt("id")!=id)return;
                if(!task.optString("status").equals(j.optString("status"))||!task.optString("cancel_decision").equals(j.optString("cancel_decision")))show(j);
            },true);
        }
    }
    void requestCancel(JSONObject t) {
        if(sending)return;
        EditText reason=new EditText(this);
        reason.setHint("Причина (необязательно)");
        reason.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(500)});
        new AlertDialog.Builder(this).setTitle("Заявка на отмену №"+t.optInt("id"))
            .setMessage("Не изменяйте остатки физически. Задание приостанавливается до решения оператора.")
            .setView(reason).setNegativeButton("Назад",null).setPositiveButton("Отправить",(d,w)->{
                if(sending||task==null||task.optInt("id")!=t.optInt("id")||!task.optString("status").equals("pending"))return;
                try {
                    JSONObject b=new JSONObject(); b.put("reason",reason.getText().toString());
                    sending=true;
                    call("/tasks/"+t.optInt("id")+"/cancel-request",b,j->{
                        t.put("status","cancel_requested"); t.put("cancel_reason",reason.getText().toString()); t.put("cancel_decision",JSONObject.NULL);
                        show(t);
                    });
                } catch(Exception e) { sending=false; error("Не удалось отправить заявку"); }
            }).show();
    }
    // Экран выполнения: адрес, количество, товар и подтверждение.
    void show(JSONObject t) {
        task=t;
        code="";
        if(Arrays.asList("done","partial").contains(t.optString("status"))) {
            completed(t,false);
            if(!t.has("cells"))call("/tasks/"+t.optInt("id"),null,j->completed(j,false));
            return;
        }
        layout("Задание №"+t.optInt("id"));
        text(kind(t)+" · "+t.optString("name")+"\nПлан: "+t.optInt("qty")+" шт."+(addr(t,"source").isEmpty()?"":"\nОткуда: "+addr(t,"source"))+(addr(t,"target").isEmpty()?"":"\nКуда: "+addr(t,"target")));
        if(!t.optString("status").equals("pending")) {
            text(taskStatus(t));
            if(t.optString("status").equals("cancel_requested")) {
                text("Заявка отправлена. Дождитесь решения оператора. Выполнение приостановлено.");
                if(!addr(t,"cancel_reason").isEmpty())text("Причина: "+addr(t,"cancel_reason"));
                button("Проверить решение",()->{if(!sending)call("/tasks/"+t.optInt("id"),null,j->show(j));});
            }
            button("Назад",()->{filter="pending";home();});
            return;
        }
        if("rejected".equals(t.optString("cancel_decision")))status(message,"Оператор отклонил отмену. Выполните задание.",true);
        boolean move=t.optString("kind").equals("move"),pick=t.optString("kind").equals("pick");
        text("1. Подтвердите адрес ячейки: "+(addr(t,"source").isEmpty()?addr(t,"target"):addr(t,"source")));
        address=dropdown("Ячейка не выбрана",cellAddresses);
        watchAddress(address,addr(t,"source").isEmpty()?addr(t,"target"):addr(t,"source"));
        button("Сканировать QR ячейки",()->scan("address"));
        if(move) {
            text("Следующий адрес: "+addr(t,"target"));
            target=dropdown("Ячейка назначения не выбрана",cellAddresses);
            watchAddress(target,addr(t,"target"));
            button("Сканировать QR назначения",()->scan("target"));
        }text("2. Укажите фактическое количество (1–"+t.optInt("qty")+")");
        actual=edit(""+t.optInt("qty"));
        actual.setInputType(2);
        if(pick) {
            text("3. Выберите товар из списка или сканируйте штрихкод");
            productChoice=dropdown("Выберите товар",productNames);
            codeView=text("Товар не подтверждён");
            productChoice.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
                public void onItemSelected(AdapterView<?> parent,View view,int position,long id) {
                    String value=selectedValue(productChoice,productCodes);
                    boolean correct=!value.isEmpty()&&value.equals(expectedCode(t));
                    markChoice(productChoice,position==0||correct);
                    if(position==0) {
                        codeView.setText("Товар не подтверждён");
                        codeView.setTextColor(0xff173b39);
                        codeView.setBackgroundColor(android.graphics.Color.TRANSPARENT);
                    }
                    else status(codeView,correct?"Выбран товар: "+t.optString("name"):"Ошибка: выбран другой товар",correct);
                }
                public void onNothingSelected(AdapterView<?> parent) { }
            });
            button("Сканировать товар",()->scan("product"));
        }button("Завершить задание",()-> {
            if(sending)return;
            if(!validate(move,pick))return;
            message.setVisibility(View.GONE);
            try {
                JSONObject b=new JSONObject();
                b.put("actual",Integer.parseInt(actual.getText().toString()));
                b.put("address",selectedValue(address,cellAddresses));
                if(move)b.put("target_address",selectedValue(target,cellAddresses));
                b.put("code",code);
                sending=true;
                call("/tasks/"+t.optInt("id")+"/confirm",b,j-> {
                    completed(j.getJSONObject("task"),j.optString("status").equals("already_done"));
                });
            }catch(Exception e) {
                sending=false;
                error("Проверьте количество и адрес");
            }
        });
        button("Подать заявку на отмену",()->requestCancel(t));
        button("Назад",()->home());
    }
    void completed(JSONObject t,boolean repeated) {
        task=t;
        layout("Результат задания №"+t.optInt("id"));
        status(message,(repeated?"Уже подтверждено. ":"")+taskStatus(t),true);
        text(kind(t)+" · "+t.optString("name")+"\nПлан: "+t.optInt("qty")+" шт.\nФакт: "+t.optInt("actual")+" шт."
            +(addr(t,"source").isEmpty()?"":"\nОткуда: "+addr(t,"source"))
            +(addr(t,"target").isEmpty()?"":"\nКуда: "+addr(t,"target")));
        JSONArray cells=t.optJSONArray("cells");
        text("Остатки на момент обновления");
        if(cells==null)text("Загружаем остатки…");
        else for(int i=0;i<cells.length();i++) {
            JSONObject cell=cells.optJSONObject(i);
            text("Ячейка "+cell.optString("address"));
            text(t.optString("name")+" — "+cell.optInt("product_qty")+" шт.");
            JSONArray items=cell.optJSONArray("items");
            if(items==null||items.length()==0)text("Ячейка пуста");
            else for(int k=0;k<items.length();k++) {
                JSONObject item=items.optJSONObject(k);
                if(item.optInt("product_id")==t.optInt("product_id"))continue;
                text(item.optString("name")+" — "+item.optInt("qty")+" шт.");
            }
        }
        button("Обновить остатки",()->call("/tasks/"+t.optInt("id"),null,j->completed(j,false)));
        button("К ожидающим заданиям",()->{filter="pending";home();});
    }
    String normalize(String s) {
        return s.trim().toUpperCase(Locale.ROOT).replace('А','A').replace('Б','B').replace('В','B').replaceAll("\\s+","");
    }
    void scan(String mode) {
        scanMode=mode;
        IntentIntegrator scanner=new IntentIntegrator(this);
        if(mode.equals("product")) {
            scanner.setCaptureActivity(ProductCaptureActivity.class);
            scanner.setDesiredBarcodeFormats(Arrays.asList("EAN_13",IntentIntegrator.QR_CODE));
            scanner.setOrientationLocked(true);
            scanner.setPrompt("Наведите камеру на QR-код или штрихкод товара");
        }else {
            scanner.setCaptureActivity(CellCaptureActivity.class);
            scanner.setOrientationLocked(true);
            scanner.setDesiredBarcodeFormats(Collections.singletonList(IntentIntegrator.QR_CODE));
            scanner.setPrompt("Наведите камеру на QR-код ячейки");
        }
        scanner.setBeepEnabled(false).initiateScan();
    }
    void voice() {
        try {
            Intent i=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(RecognizerIntent.EXTRA_LANGUAGE,"ru-RU");
            startActivityForResult(i,77);
        }catch(Exception e) {
            error("Распознавание речи недоступно");
        }
    }
    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if(request==77) {
            if(result!=RESULT_OK||data==null) {
                error("Запрос не распознан");
                return;
            }ArrayList<String> a=data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            String phrase=a==null||a.isEmpty()?"":a.get(0);
            String s=phrase.toLowerCase(Locale.ROOT).replace("один","1").replace("два","2").replace("три","3").replace("четыре","4").replace("бэ","б").replace("дэфис","-").replace("дефис","-");
            java.util.regex.Matcher m=java.util.regex.Pattern.compile("([аaбbв])\\s*[-– ]*([0-9]+)\\s*[-– ]*([0-9]+)",java.util.regex.Pattern.CASE_INSENSITIVE).matcher(s);
            if(!m.find()) {
                error("Адрес не распознан: "+phrase);
                return;
            }String ad=normalize(m.group(1)+"-"+m.group(2)+"-"+m.group(3));
            call("/cells/"+ad,null,j-> {
                StringBuilder out=new StringBuilder("Ячейка "+ad+": ");
                JSONArray items=j.getJSONArray("items");
                if(items.length()==0)out.append("пусто");
                for(int k=0;
                k<items.length();
                k++) {
                    JSONObject p=items.getJSONObject(k);
                    out.append(p.getString("name")).append(" — ").append(p.getInt("qty")).append(" шт. ");
                }status(message,out.toString(),true);
                if(ready)tts.speak(out.toString(),TextToSpeech.QUEUE_FLUSH,null,"stock");
                else message.append("\nОзвучивание недоступно");
            });
            return;
        }IntentResult scan=IntentIntegrator.parseActivityResult(request,result,data);
        if(scan!=null&&scan.getContents()!=null&&task!=null&&task.optString("status").equals("pending")) {
            String v=scan.getContents();
            if(scanMode.equals("address")) {
                selectScanned(address,cellAddresses,normalize(v));
                String expected=addr(task,"source");
                if(expected.isEmpty())expected=addr(task,"target");
                if(!normalize(v).equals(expected)) {
                    markChoice(address,false);
                    error("Неверный адрес. Ожидается "+expected);
                }else {
                    markChoice(address,true);
                    status(message,"Адрес подтверждён. Продолжайте выполнение.",true);
                }
            }else if(scanMode.equals("target")) {
                selectScanned(target,cellAddresses,normalize(v));
                if(!normalize(v).equals(addr(task,"target"))) {
                    markChoice(target,false);
                    error("Неверный адрес назначения");
                }else {
                    markChoice(target,true);
                    status(message,"Адрес подтверждён. Продолжайте выполнение.",true);
                }
            }else {
                String scanned=v.trim();
                int matched=-1;
                for(int i=0;i<productCodes.size();i++) {
                    if(scanned.equals(productCodes.get(i))||scanned.equals(originalCodes.get(i))) {
                        if(matched!=-1) { matched=-2; break; }
                        matched=i;
                    }
                }
                code=matched>=0?productCodes.get(matched):"";
                selectScanned(productChoice,productCodes,code);
                android.util.Log.d("WAREHOUSE_SCAN","Scanned: "+code+" Expected: "+expectedCode(task));
                boolean correct=code.equals(expectedCode(task));
                status(codeView,correct?"Найден товар: "+task.optString("name"):"Ошибка: код не соответствует товару",correct);
                if(!correct)error("Штрихкод не соответствует товару задания");
            }
        }
    }
    @Override protected void onResume() {
        super.onResume(); pollHandler.removeCallbacks(healthTick); pollHandler.post(healthTick); pollHandler.removeCallbacks(pollTick); pollHandler.postDelayed(pollTick,4000);
    }
    @Override protected void onPause() {
        pollHandler.removeCallbacks(healthTick); pollHandler.removeCallbacks(pollTick); super.onPause();
    }
    @Override protected void onDestroy() {
        if(choicePopup!=null)choicePopup.dismiss();
        if(activeToast!=null)activeToast.cancel();
        pollHandler.removeCallbacks(pollTick);
        if(tts!=null)tts.shutdown();
        pollHandler.removeCallbacks(healthTick); healthWorker.shutdownNow();
        worker.shutdown();
        super.onDestroy();
    }
}
