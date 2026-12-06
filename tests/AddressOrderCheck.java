import com.smartwarehouse.app.AddressOrder;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public class AddressOrderCheck {
    public static void main(String[] args) {
        List<String> addresses=new ArrayList<>(Arrays.asList("B-1-1","A-1-10","A-1-2","A-1-1"));
        Collections.sort(addresses,AddressOrder::compare);
        if(!addresses.equals(Arrays.asList("A-1-1","A-1-2","A-1-10","B-1-1")))throw new AssertionError(addresses);
        System.out.println("Android address ordering: PASS");
    }
}
