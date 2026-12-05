package com.smartwarehouse.app;

import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.math.BigInteger;
import java.util.Locale;

/** Natural address order: A-1-2 precedes A-1-10. */
public final class AddressOrder {
    private static final Pattern PART = Pattern.compile("\\d+|\\D+");
    private AddressOrder() { }
    public static int compare(String a,String b) {
        Matcher left=PART.matcher(a.toUpperCase(Locale.ROOT));
        Matcher right=PART.matcher(b.toUpperCase(Locale.ROOT));
        while(true) {
            boolean hasLeft=left.find(),hasRight=right.find();
            if(!hasLeft||!hasRight)return hasLeft?1:hasRight?-1:0;
            String x=left.group(),y=right.group();
            int result=Character.isDigit(x.charAt(0))&&Character.isDigit(y.charAt(0))
                ?new BigInteger(x).compareTo(new BigInteger(y)):x.compareTo(y);
            if(result!=0)return result;
        }
    }
}
