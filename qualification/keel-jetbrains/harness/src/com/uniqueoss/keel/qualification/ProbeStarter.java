package com.uniqueoss.keel.qualification;

import com.intellij.openapi.application.ApplicationStarter;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.actionSystem.*;
import com.intellij.openapi.actionSystem.impl.SimpleDataContext;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.project.ProjectManager;
import com.intellij.openapi.ui.TestDialogManager;
import com.intellij.openapi.ui.Messages;
import com.intellij.ide.trustedProjects.TrustedProjects;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public final class ProbeStarter implements ApplicationStarter {
    @Override public boolean isHeadless(){ return true; }
    @Override public int getRequiredModality(){ return NOT_IN_EDT; }
    @Override public boolean getShouldReportStatistics(){ return false; }
    @Override public void main(List<String> args) {
        Project project = null;
        try {
            if (args.size() != 2) throw new AssertionError("Expected synthetic fixture path");
            AnAction action = ActionManager.getInstance().getAction("com.uniqueoss.keel.InspectMetadata");
            if (action == null || !action.getClass().getName().equals("com.uniqueoss.keel.InspectAction"))
                throw new AssertionError("Installed action not registered");
            System.out.println("HOST PASS: actual plugin action class registered");
            AnActionEvent none = AnActionEvent.createFromAnAction(action,null,"KeelQualifier",DataContext.EMPTY_CONTEXT);
            action.update(none);
            if (none.getPresentation().isEnabled()) throw new AssertionError("No-project action enabled");
            System.out.println("HOST PASS: absent project disabled");
            Path path = Path.of(args.get(1)).toRealPath();
            project = ProjectManager.getInstance().createProject("Keel synthetic fixture", path.toString());
            if (project == null) throw new AssertionError("Synthetic project creation failed");
            Project p = project;
            TrustedProjects.setProjectTrusted(p, true); // disposable fixture only
            DataContext context = SimpleDataContext.getProjectContext(p);
            AnActionEvent event = AnActionEvent.createFromAnAction(action,null,"KeelQualifier",context);
            action.update(event);
            if (!event.getPresentation().isEnabled()) throw new AssertionError("Trusted project action disabled");
            System.out.println("HOST PASS: trusted synthetic project enables action");
            CountDownLatch latch = new CountDownLatch(1);
            AtomicReference<String> report = new AtomicReference<>();
            var old = TestDialogManager.setTestDialog(text -> {report.set(text);latch.countDown();return Messages.OK;});
            try {
                ApplicationManager.getApplication().invokeAndWait(() -> action.actionPerformed(event));
                if (!latch.await(40,TimeUnit.SECONDS)) throw new AssertionError("Actual action report not observed");
                String text = report.get();
                if (text == null || !text.contains("Architecture: 1 modules, 0 dependencies, known languages: Python") || !text.contains("0 recorded review-only command plans")) throw new AssertionError("Actual action report mismatch");
                System.out.println("HOST PASS: native registered action produced exact expected fixture report");
                System.out.println("HOST TEST RESULT 4/4");
            } finally { TestDialogManager.setTestDialog(old); }
            System.exit(0);
        } catch (Throwable t) {
            t.printStackTrace();
            System.exit(1);
        }
    }
}
