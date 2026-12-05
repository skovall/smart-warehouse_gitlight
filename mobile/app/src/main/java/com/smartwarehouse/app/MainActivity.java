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
    final Runnable pollTick=new Runnable() { public void run() { pollStatus(); pollHandler.postDelayed(this,4000); } };
    TextView message,codeView;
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
        ScrollView scroll=new ScrollView(this);
        root=new LinearLayout(this);
        root.setOrientation(1);
        root.setPadding(dp(16),dp(20),dp(16),dp(24));
        scroll.setBackgroundColor(0xfff3f5f7);
        scroll.addView(root);
        setContentView(scroll);
        TextView h=text(title);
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
        android.widget.Toast.makeText(this,s,android.widget.Toast.LENGTH_LONG).show();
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
    void button(String s,Runnable r) {
        Button b=new Button(this);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextColor(0xffffffff);
        b.setBackground(bg(0xff176b59,0xff176b59));
        b.setMinHeight(dp(48));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);
        lp.setMargins(0,dp(6),0,dp(6));
        root.addView(b,lp);
        b.setOnClickListener(v->r.run());
    }
    // Первый пункт — подсказка, а не автоматически подтверждённый адрес/товар.
    Spinner dropdown(String hint,List<String> labels) {
        Spinner v=new Spinner(this,Spinner.MODE_DROPDOWN);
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
        String url=base+path;
        int version=screenVersion;
        worker.submit(()-> {
            try {
                HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();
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
                    if(version!=screenVersion)return;
                    try {
                        if(status>=400)throw new Exception(j.optString("detail"));
                        result.accept(j);
                    }catch(Exception e) {
                        if(!quiet)error(e.getMessage());
                    }
                });
            }catch(Exception e) {
                runOnUiThread(()-> { if(body!=null)sending=false; if(quiet)polling=false; if(version==screenVersion&&!quiet)error("Нет связи с сервером. Проверьте подключение и повторите."); });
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
        layout("Smart Warehouse · Кладовщик");
        text("1. Подключитесь к серверу. 2. Выберите задание. 3. Следуйте подсказкам.");
        text("Адрес сервера");
        api=edit(base);
        button("Подключить / обновить задания",()-> {
            base=api.getText().toString().replaceAll("/+$","");
            getPreferences(0).edit().putString("api",base).apply();
            home();
        });
        button("🎙 Остатки голосом",()->voice());
        button("Ожидающие задания",()-> {filter="pending";home();});
        button("Заявки на отмену",()-> {filter="cancel_requested";home();});
        button("Выполненные задания",()-> {filter="done";home();});
        button("Отменённые задания",()-> {filter="cancelled";home();});
        TextView connection=text("Проверяем соединение…");
        text("Задания");
        taskList=new LinearLayout(this);
        taskList.setOrientation(1);
        root.addView(taskList);
        listSnapshot="";
        call("/state",null,j-> {
            status(connection,"Сервер подключён",true);
            renderTaskList(j);
        });
    }
    String expectedCode(JSONObject t) { return t.optString("scan_code",t.optString("code")); }
    String taskStatus(JSONObject t) {
        switch(t.optString("status")) {
            case "done":return "Готово";
            case "cancelled":return "Отменено оператором";
            case "cancel_requested":return "Ожидает решения оператора";
            default:return "rejected".equals(t.optString("cancel_decision"))?"Отмена отклонена — выполнить задание":"Ожидает";
        }
    }
    void renderTaskList(JSONObject j)throws Exception {
        cellAddresses.clear();
        JSONArray cells=j.getJSONArray("cells");
        for(int i=0;i<cells.length();i++)cellAddresses.add(cells.getJSONObject(i).getString("address"));
        Collections.sort(cellAddresses);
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
        taskList.removeAllViews();
        LinearLayout page=root;
        root=taskList;
        try {
            int count=0;
            for(int i=0;i<a.length();i++) {
                JSONObject t=a.getJSONObject(i);
                if(!filter.equals(t.optString("status")))continue;
                count++;
                button("№"+t.optInt("id")+" · "+kind(t)+"\n"+t.optString("name")+" · "+t.optInt("qty")+" шт. · "+taskStatus(t),()->show(t));
            }
            if(count==0)text("Нет заданий в этой категории");
        } finally { root=page; }
    }
    void pollStatus() {
        if(polling||sending||isFinishing())return;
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
        address=dropdown("Выберите ячейку",cellAddresses);
        watchAddress(address,addr(t,"source").isEmpty()?addr(t,"target"):addr(t,"source"));
        button("Сканировать QR ячейки",()->scan("address"));
        if(move) {
            text("Следующий адрес: "+addr(t,"target"));
            target=dropdown("Выберите ячейку назначения",cellAddresses);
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
                    status(message,j.optString("status").equals("already_done")?"Уже выполнено":"Операция выполнена",true);
                    t.put("status","done");
                    layout("Задание №"+t.optInt("id"));
                    status(message,"Задание выполнено. Остатки обновлены.",true);
                    button("К списку заданий",()->home());
                });
            }catch(Exception e) {
                error("Проверьте количество и адрес");
            }
        });
        button("Подать заявку на отмену",()->requestCancel(t));
        button("Назад",()->home());
    }
    String normalize(String s) {
        return s.trim().toUpperCase(Locale.ROOT).replace('А','A').replace('Б','B').replace('В','B').replaceAll("\\s+","");
    }
    void scan(String mode) {
        scanMode=mode;
        IntentIntegrator scanner=new IntentIntegrator(this);
        if(mode.equals("product")) {
            scanner.setCaptureActivity(ProductCaptureActivity.class);
            scanner.setDesiredBarcodeFormats(Collections.singletonList("EAN_13"));
            scanner.setOrientationLocked(true);
            scanner.setPrompt("Наведите камеру на штрихкод товара");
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
        super.onResume(); pollHandler.removeCallbacks(pollTick); pollHandler.postDelayed(pollTick,4000);
    }
    @Override protected void onPause() {
        pollHandler.removeCallbacks(pollTick); super.onPause();
    }
    @Override protected void onDestroy() {
        pollHandler.removeCallbacks(pollTick);
        if(tts!=null)tts.shutdown();
        worker.shutdown();
        super.onDestroy();
    }
}
